import type { RuleSetDependencies, RuleSetReleasePort } from '../../application/ports.js';
import type { ApprovalRecord } from '../../domain/approval.js';
import { ServiceError } from '../../domain/errors.js';
import type { PublicationRecord } from '../../domain/publication.js';
import type { RevocationRecord } from '../../domain/revocation.js';
import { appliesToSite, type RuleSetPackage, type RuleSetReference } from '../../domain/rule-set.js';
import { validateRuleSet } from '../../validation/rule-set-validator.js';
import { canonicalJson, sha256 } from '../signed-release.js';
import { isUniqueViolation, type SqlClient, type SqlExecutor, type SqlParam } from './sql-client.js';

/**
 * Paquetes de reglas AP versionados en las tablas de FVL `mat_parametro_version` y `mat_parametro_valor`.
 * Una fila de versión por paquete (`id` = `ruleSetId`). La aprobación y la publicación se guardan juntas,
 * porque `CK_mat_parametro_version_2` exige aprobador, fechas y huella en el mismo cambio.
 */
export const RULE_CODES = {
  package: 'AP.REGLAS.PAQUETE',
  author: 'AP.REGLAS.AUTOR',
  approval: 'AP.REGLAS.APROBACION',
  publication: 'AP.REGLAS.PUBLICACION',
  revocation: 'AP.REGLAS.REVOCACION',
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string): boolean => UUID.test(value);

const uuid = (name: string, value: string): SqlParam => ({ name, type: 'uuid', value });
const text = (name: string, value: string): SqlParam => ({ name, type: 'text', value });

const NOT_REVOKED = `NOT EXISTS (SELECT 1 FROM dbo.mat_parametro_valor r WHERE r.version_id = v.id AND r.codigo = N'${RULE_CODES.revocation}')`;

export interface RuleSetState {
  readonly pack: RuleSetPackage;
  readonly authorId: string;
  readonly approval: ApprovalRecord | null;
  readonly published: boolean;
  readonly revoked: boolean;
}

export interface RuleSetSummary {
  readonly ruleSetId: string;
  readonly version: string;
  readonly status: 'draft' | 'approved' | 'published' | 'revoked';
  readonly validFrom: string | null;
}

interface StateRow {
  id: string;
  version: string;
  vigente_desde: Date | null;
  paquete: string | null;
  autor: string | null;
  aprobacion: string | null;
  revocacion: string | null;
}

const STATE_SELECT = `SELECT v.id, v.version, v.vigente_desde,
  (SELECT texto FROM dbo.mat_parametro_valor WHERE version_id = v.id AND codigo = N'${RULE_CODES.package}') AS paquete,
  (SELECT texto FROM dbo.mat_parametro_valor WHERE version_id = v.id AND codigo = N'${RULE_CODES.author}') AS autor,
  (SELECT texto FROM dbo.mat_parametro_valor WHERE version_id = v.id AND codigo = N'${RULE_CODES.approval}') AS aprobacion,
  (SELECT texto FROM dbo.mat_parametro_valor WHERE version_id = v.id AND codigo = N'${RULE_CODES.revocation}') AS revocacion
FROM dbo.mat_parametro_version v`;

function parsePackage(value: string | null): RuleSetPackage {
  if (!value) throw new ServiceError('unavailable', 'La versión de reglas no tiene paquete.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ServiceError('unavailable', 'El paquete de reglas guardado no es JSON válido.');
  }
  validateRuleSet(parsed);
  return parsed;
}

function toState(row: StateRow): RuleSetState {
  const pack = parsePackage(row.paquete);
  if (pack.ruleSetId.toLowerCase() !== row.id.toLowerCase()) {
    throw new ServiceError('unavailable', 'El paquete no corresponde a su versión.');
  }
  return {
    pack,
    authorId: row.autor ?? '',
    approval: row.aprobacion ? JSON.parse(row.aprobacion) as ApprovalRecord : null,
    published: row.vigente_desde !== null,
    revoked: row.revocacion !== null,
  };
}

const reference = ({ ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility }: RuleSetPackage):
  RuleSetReference => ({ ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility });

async function readState(executor: SqlExecutor, ruleSetId: string, lock = false): Promise<RuleSetState | null> {
  if (!isUuid(ruleSetId)) return null;
  const rows = await executor.query<StateRow>(
    `${STATE_SELECT}${lock ? ' WITH (UPDLOCK, HOLDLOCK)' : ''} WHERE v.id = @id AND v.app = 'AP'`,
    [uuid('id', ruleSetId)],
  );
  return rows[0] ? toState(rows[0]) : null;
}

async function insertValue(executor: SqlExecutor, versionId: string, code: string, value: string, unit: string | null, reference: string) {
  await executor.query(
    `INSERT INTO dbo.mat_parametro_valor (version_id, codigo, numero, texto, unidad, referencia)
     VALUES (@id, @codigo, NULL, @texto, @unidad, @referencia)`,
    [uuid('id', versionId), text('codigo', code), text('texto', value),
      { name: 'unidad', type: 'text', value: unit }, text('referencia', reference.slice(0, 250))],
  );
}

/** Registra la acción en `mat_auditoria` cuando la tabla existe (en la BD de FVL siempre existe). */
async function audit(executor: SqlExecutor, action: string, versionId: string, actorId: string) {
  const [table] = await executor.query<{ existe: number | null }>(`SELECT OBJECT_ID(N'dbo.mat_auditoria', N'U') AS existe`);
  if (!table?.existe) return;
  await executor.query(
    `INSERT INTO dbo.mat_auditoria (app, usuario_id, ocurrido_en, accion, objeto_tipo, objeto_id, exito)
     VALUES ('AP', @usuario, SYSDATETIMEOFFSET(), @accion, 'PARAMETRO_VERSION', @objeto, 1)`,
    [uuid('usuario', actorId), text('accion', action), uuid('objeto', versionId)],
  );
}

function requireUuid(value: string, label: string) {
  if (!isUuid(value)) throw new ServiceError('invalid', `${label} debe ser el uuid de un usuario registrado.`);
}

export function createSqlRuleRelease(client: SqlClient, verify: (pack: RuleSetPackage) => void) {
  const repository: RuleSetDependencies['repository'] = {
    async findCurrent(siteId) {
      const [row] = await client.query<StateRow>(
        `${STATE_SELECT} WHERE v.app = 'AP' AND v.vigente_desde IS NOT NULL AND v.vigente_desde <= SYSDATETIMEOFFSET()
          AND ${NOT_REVOKED} AND EXISTS (SELECT 1 FROM dbo.mat_parametro_valor p WHERE p.version_id = v.id AND p.codigo = N'${RULE_CODES.package}')
         ORDER BY v.vigente_desde DESC OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY`,
      );
      if (!row) return null;
      const { pack } = toState(row);
      return appliesToSite(pack.siteId, siteId) ? reference(pack) : null;
    },
    async findPackage(ruleSetId, siteId) {
      const state = await readState(client, ruleSetId);
      if (!state || !state.published || state.revoked || !appliesToSite(state.pack.siteId, siteId)) return null;
      return state.pack;
    },
  };

  const release: RuleSetReleasePort = {
    async saveDraft(pack, authorId, source) {
      requireUuid(pack.ruleSetId, 'El ruleSetId');
      requireUuid(authorId, 'El autor');
      const ruleVersion = String(pack.payload.version);
      try {
        await client.transaction(async (tx) => {
          await tx.query(
            `INSERT INTO dbo.mat_parametro_version (id, app, version, fuente) VALUES (@id, 'AP', @version, @fuente)`,
            [uuid('id', pack.ruleSetId), text('version', ruleVersion),
              text('fuente', (source?.trim() || `motor_reglas_ap ${ruleVersion}`).slice(0, 350))],
          );
          await insertValue(tx, pack.ruleSetId, RULE_CODES.package, JSON.stringify(pack), 'application/json', 'motor_reglas_ap · borrador');
          await insertValue(tx, pack.ruleSetId, RULE_CODES.author, authorId, null, 'Autor del borrador');
          await audit(tx, 'REGLAS_BORRADOR', pack.ruleSetId, authorId);
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ServiceError('invalid', `Ya existe la versión ${ruleVersion} de las reglas AP.`);
        throw error;
      }
    },

    async recordApproval(ruleSetId, _version, approval) {
      requireUuid(approval.approverId, 'El aprobador');
      await client.transaction(async (tx) => {
        const state = await readState(tx, ruleSetId, true);
        if (!state) throw new ServiceError('not-found', 'No existe el borrador de reglas.');
        if (state.published) throw new ServiceError('invalid', 'La versión ya está publicada.');
        if (state.approval) throw new ServiceError('invalid', 'La versión ya tiene aprobación clínica.');
        if (state.authorId.toLowerCase() === approval.approverId.toLowerCase()) {
          throw new ServiceError('forbidden', 'El autor y el aprobador clínico deben ser identidades distintas.');
        }
        await insertValue(tx, ruleSetId, RULE_CODES.approval, JSON.stringify(approval), 'application/json',
          approval.clinicalDecisionReference);
        await audit(tx, 'REGLAS_APROBACION', ruleSetId, approval.approverId);
      });
    },

    async publishAtomically(pack, publication: PublicationRecord) {
      requireUuid(publication.publishedBy, 'El publicador');
      try {
        await client.transaction(async (tx) => {
          const state = await readState(tx, pack.ruleSetId, true);
          if (!state) throw new ServiceError('not-found', 'No existe el borrador de reglas.');
          if (state.published) throw new ServiceError('invalid', 'La versión ya está publicada.');
          if (!state.approval) throw new ServiceError('forbidden', 'La publicación requiere aprobación clínica previa.');
          const actors = [state.authorId, state.approval.approverId, publication.publishedBy].map((id) => id.toLowerCase());
          if (state.approval.approverId.toLowerCase() !== publication.approvedBy.toLowerCase() || new Set(actors).size !== 3) {
            throw new ServiceError('forbidden', 'Autor, aprobador y publicador deben ser las identidades registradas y distintas.');
          }
          const approvedDigest = sha256(canonicalJson(state.pack.payload));
          if (approvedDigest !== pack.digest.value.toLowerCase()) {
            throw new ServiceError('invalid', 'El contenido difiere del borrador aprobado.');
          }
          if (Date.parse(pack.validFrom) < Date.parse(state.approval.approvedAt)) {
            throw new ServiceError('invalid', 'La vigencia no puede empezar antes de la aprobación.');
          }
          verify(pack);
          await tx.query(
            `UPDATE dbo.mat_parametro_version SET aprobador_id = @aprobador, aprobado_en = @aprobado,
               vigente_desde = @desde, huella = @huella WHERE id = @id AND vigente_desde IS NULL`,
            [uuid('aprobador', state.approval.approverId),
              { name: 'aprobado', type: 'datetimeoffset', value: new Date(state.approval.approvedAt) },
              { name: 'desde', type: 'datetimeoffset', value: new Date(pack.validFrom) },
              { name: 'huella', type: 'binary', value: Buffer.from(approvedDigest, 'hex') },
              uuid('id', pack.ruleSetId)],
          );
          await tx.query(
            `UPDATE dbo.mat_parametro_valor SET texto = @texto, referencia = N'motor_reglas_ap · publicado'
             WHERE version_id = @id AND codigo = N'${RULE_CODES.package}'`,
            [text('texto', JSON.stringify(pack)), uuid('id', pack.ruleSetId)],
          );
          await insertValue(tx, pack.ruleSetId, RULE_CODES.publication, JSON.stringify(publication), 'application/json',
            'Publicación del paquete de reglas');
          await audit(tx, 'REGLAS_PUBLICACION', pack.ruleSetId, publication.publishedBy);
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ServiceError('invalid', 'Ya existe una versión AP con esa misma vigencia.');
        throw error;
      }
    },

    async revoke(revocation: RevocationRecord) {
      requireUuid(revocation.revokedBy, 'Quien revoca');
      await client.transaction(async (tx) => {
        const state = await readState(tx, revocation.ruleSetId, true);
        if (!state || !state.published) throw new ServiceError('not-found', 'No existe una versión publicada con ese id.');
        if (state.revoked) throw new ServiceError('invalid', 'La versión ya está revocada.');
        await insertValue(tx, revocation.ruleSetId, RULE_CODES.revocation, JSON.stringify(revocation), 'application/json',
          revocation.reasonCode);
        await audit(tx, 'REGLAS_REVOCACION', revocation.ruleSetId, revocation.revokedBy);
      });
    },
  };

  return {
    repository,
    artifacts: {
      async readPackage(ruleSetId: string, version: string, siteId: string) {
        const pack = await repository.findPackage(ruleSetId, siteId);
        return pack?.version === version ? pack : null;
      },
    } satisfies RuleSetDependencies['artifacts'],
    signatures: { async verify(pack: RuleSetPackage) { verify(pack); } } satisfies RuleSetDependencies['signatures'],
    release,
    async isReady() {
      await client.query(`SELECT TOP (0) id FROM dbo.mat_parametro_version; SELECT TOP (0) version_id FROM dbo.mat_parametro_valor`);
      return true;
    },
  };
}

/** Consultas de administración que usa el comando de publicación. */
export function createSqlRuleAdmin(client: SqlClient) {
  return {
    async findActiveUserId(email: string): Promise<string> {
      const [row] = await client.query<{ uuid: string }>(
        `SELECT uuid FROM dbo.usuario WHERE Email = @email AND estado = 'A'`, [text('email', email.trim().toLowerCase())],
      );
      if (!row) throw new ServiceError('not-found', `No hay un usuario activo con el correo ${email}.`);
      return row.uuid.toLowerCase();
    },
    async loadState(ruleSetId: string): Promise<RuleSetState> {
      const state = await readState(client, ruleSetId);
      if (!state) throw new ServiceError('not-found', 'No existe una versión de reglas con ese id.');
      return state;
    },
    async list(): Promise<RuleSetSummary[]> {
      const rows = await client.query<StateRow>(
        `${STATE_SELECT} WHERE v.app = 'AP' AND EXISTS (SELECT 1 FROM dbo.mat_parametro_valor p WHERE p.version_id = v.id AND p.codigo = N'${RULE_CODES.package}')
         ORDER BY CASE WHEN v.vigente_desde IS NULL THEN 0 ELSE 1 END, v.vigente_desde DESC`,
      );
      return rows.map((row) => ({
        ruleSetId: row.id.toLowerCase(),
        version: row.version,
        status: row.revocacion ? 'revoked' : row.vigente_desde ? 'published' : row.aprobacion ? 'approved' : 'draft',
        validFrom: row.vigente_desde ? row.vigente_desde.toISOString() : null,
      }));
    },
  };
}

export type SqlRuleAdmin = ReturnType<typeof createSqlRuleAdmin>;
