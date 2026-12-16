import { parseArgs } from 'node:util';
import { approveRuleSet } from '../application/approve-rule-set.js';
import type { RuleSetReleasePort } from '../application/ports.js';
import { publishRuleSet, saveRuleSetDraft } from '../application/release-rule-set.js';
import { revokeRuleSet } from '../application/revoke-rule-set.js';
import { ServiceError } from '../domain/errors.js';
import { ALL_SITES, type RuleSetPackage } from '../domain/rule-set.js';
import { canonicalJson, sha256 } from '../infrastructure/signed-release.js';
import type { SqlRuleAdmin } from '../infrastructure/sql/sql-rule-release.js';

/** Lo que el comando usa del motor: ejecutar los casos del paquete y conocer la versión del evaluador. */
export interface MotorPort {
  readonly VERSION_EVALUADOR: string;
  ejecutarCasos(configuracion: unknown): { total: number; fallos: { regla: string | null; motivo: string }[] };
}

export interface RuleSetCommandDependencies {
  readonly admin: SqlRuleAdmin;
  readonly release: RuleSetReleasePort;
  readonly motor: MotorPort;
  readonly readJson: (path: string) => Promise<unknown>;
  readonly verify: (pack: RuleSetPackage) => void;
  readonly sign?: ((pack: RuleSetPackage) => RuleSetPackage) | undefined;
  readonly now: () => Date;
  readonly newId: () => string;
  readonly out: (line: string) => void;
}

export const USAGE = `Uso: node scripts/rule-set.mjs <comando> [opciones]
  draft   --file <reglas.json> --author <correo> [--source <texto>] [--min-app <x.y.z>]
  approve --id <ruleSetId> --approver <correo> --reference <acta o decisión clínica>
  publish --id <ruleSetId> --publisher <correo> [--from <ISO>] [--until <ISO>]
  revoke  --id <ruleSetId> --by <correo> --reason <código>
  list`;

const YEARS_VALID = 5;
const SEMVER = /^\d+\.\d+\.\d+$/;

const required = (values: Record<string, string | boolean | undefined>, name: string): string => {
  const value = values[name];
  if (typeof value !== 'string' || !value.trim()) throw new ServiceError('invalid', `Falta --${name}.`);
  return value.trim();
};

const isoDate = (value: string | undefined, fallback: Date, name: string): Date => {
  if (value === undefined) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new ServiceError('invalid', `--${name} debe ser una fecha ISO 8601.`);
  return parsed;
};

/** Paquete en borrador: sede global, compatibilidad por versión del evaluador y huella del contenido. */
export function buildDraftPackage(payload: Record<string, unknown>, motor: MotorPort, id: string, now: Date, minimumAppVersion = '1.0.0'): RuleSetPackage {
  const version = /^AP-base-(\d+\.\d+\.\d+)$/.exec(String(payload.version))?.[1];
  if (!version) throw new ServiceError('invalid', 'La versión de las reglas debe usar el formato AP-base-x.y.z.');
  if (!SEMVER.test(minimumAppVersion)) throw new ServiceError('invalid', '--min-app debe tener el formato x.y.z.');
  const major = motor.VERSION_EVALUADOR.split('.')[0];
  return {
    schemaVersion: '1.0',
    resourceType: 'clinical-rule-set',
    ruleSetId: id,
    version,
    siteId: ALL_SITES,
    publishedAt: now.toISOString(),
    validFrom: now.toISOString(),
    validUntil: new Date(now.getTime() + YEARS_VALID * 365 * 86_400_000).toISOString(),
    minimumAppVersion,
    evaluatorCompatibility: { engineId: 'motor_reglas_ap', minimumVersion: motor.VERSION_EVALUADOR, maximumVersion: `${major}.999.999` },
    digest: { algorithm: 'sha-256', value: sha256(canonicalJson(payload)) },
    payload,
  };
}

export async function runRuleSetCommand(argv: readonly string[], deps: RuleSetCommandDependencies): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: [...rest],
    options: {
      file: { type: 'string' }, author: { type: 'string' }, source: { type: 'string' }, 'min-app': { type: 'string' },
      id: { type: 'string' }, approver: { type: 'string' }, reference: { type: 'string' }, publisher: { type: 'string' },
      from: { type: 'string' }, until: { type: 'string' }, by: { type: 'string' }, reason: { type: 'string' },
    },
    strict: true,
  });
  try {
    switch (command) {
      case 'draft': {
        const payload = await deps.readJson(required(values, 'file'));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ServiceError('invalid', 'El archivo debe contener el JSON del motor.');
        const cases = deps.motor.ejecutarCasos(payload);
        if (cases.fallos.length) {
          deps.out(`Los casos del motor fallaron (${cases.fallos.length} de ${cases.total}); no se guardó el borrador:`);
          for (const fallo of cases.fallos) deps.out(`  - ${fallo.regla ?? 'paquete'}: ${fallo.motivo}`);
          return 2;
        }
        const authorId = await deps.admin.findActiveUserId(required(values, 'author'));
        const pack = buildDraftPackage(payload as Record<string, unknown>, deps.motor, deps.newId(), deps.now(), values['min-app']);
        await saveRuleSetDraft(deps.release, pack, authorId, values.source);
        deps.out(`Borrador ${pack.ruleSetId} (${String(pack.payload.version)}) guardado; ${cases.total} casos OK.`);
        return 0;
      }
      case 'approve': {
        const state = await deps.admin.loadState(required(values, 'id'));
        const approverId = await deps.admin.findActiveUserId(required(values, 'approver'));
        await approveRuleSet(deps.release, state.pack, state.authorId, {
          approverId, approvedAt: deps.now().toISOString(), clinicalDecisionReference: required(values, 'reference'),
        });
        deps.out(`Versión ${state.pack.ruleSetId} aprobada clínicamente.`);
        return 0;
      }
      case 'publish': {
        const state = await deps.admin.loadState(required(values, 'id'));
        if (!state.approval) throw new ServiceError('forbidden', 'La publicación requiere aprobación clínica previa.');
        const publisherId = await deps.admin.findActiveUserId(required(values, 'publisher'));
        const now = deps.now();
        const from = isoDate(values.from, now, 'from');
        const until = isoDate(values.until, new Date(from.getTime() + YEARS_VALID * 365 * 86_400_000), 'until');
        const { signature: _draftSignature, ...draft } = state.pack;
        const unsigned: RuleSetPackage = { ...draft, publishedAt: now.toISOString(), validFrom: from.toISOString(), validUntil: until.toISOString() };
        const pack = deps.sign ? deps.sign(unsigned) : unsigned;
        await publishRuleSet(
          deps.release, pack,
          { authorId: state.authorId, approverId: state.approval.approverId, publisherId },
          state.approval.clinicalDecisionReference,
          async (value) => deps.verify(value),
        );
        deps.out(`Versión ${pack.ruleSetId} publicada; vigente desde ${pack.validFrom}.`);
        return 0;
      }
      case 'revoke': {
        const id = required(values, 'id');
        const state = await deps.admin.loadState(id);
        await revokeRuleSet(deps.release, {
          ruleSetId: id, version: state.pack.version, siteId: state.pack.siteId, revokedAt: deps.now().toISOString(),
          revokedBy: await deps.admin.findActiveUserId(required(values, 'by')), reasonCode: required(values, 'reason'),
        });
        deps.out(`Versión ${id} revocada.`);
        return 0;
      }
      case 'list': {
        const rows = await deps.admin.list();
        if (!rows.length) deps.out('No hay versiones de reglas AP.');
        for (const row of rows) deps.out(`${row.ruleSetId}  ${row.version}  ${row.status}  ${row.validFrom ?? '-'}`);
        return 0;
      }
      default:
        deps.out(USAGE);
        return 1;
    }
  } catch (error) {
    deps.out(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return error instanceof ServiceError ? 2 : 1;
  }
}
