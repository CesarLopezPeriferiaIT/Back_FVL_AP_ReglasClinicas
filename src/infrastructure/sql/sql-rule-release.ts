import type { RuleSetDependencies } from '../../application/ports.js';
import { ServiceError } from '../../domain/errors.js';
import { ALL_SITES, appliesToSite, type RuleSetPackage, type RuleSetReference } from '../../domain/rule-set.js';
import { validateRuleSet } from '../../validation/rule-set-validator.js';
import { canonicalJson, sha256 } from '../signed-release.js';
import type { SqlClient } from './sql-client.js';

/**
 * Motor de reglas AP desde `BD_CONTROL_PRENATAL`: una consulta simple, igual en todos los ambientes.
 * El JSON del motor vive en una sola fila de `mat_parametro_valor` (código `AP.REGLAS.PAQUETE`) de la
 * versión fija `AP_RULES_VERSION_ID`, y se actualiza en el mismo lugar con `db/reglas-clinicas/data/cargar-motor-ap.sql` (carpeta db/ del proyecto).
 * El servicio arma el paquete al vuelo: su `ruleSetId` sale de la huella del contenido, así la app
 * detecta cada cambio y las visitas abiertas conservan en el celular el paquete con que empezaron.
 */
export const AP_RULES_VERSION_ID = '9f4c993c-92e0-4a6a-9d9a-ca22c6cfbba7';
export const AP_RULES_CODE = 'AP.REGLAS.PAQUETE';

const VALID_FROM = '2026-01-01T00:00:00.000Z';
const VALID_UNTIL = '2100-01-01T00:00:00.000Z';
/** Rango del evaluador del motor (`VERSION_EVALUADOR`) que puede ejecutar este paquete. */
const EVALUATOR = { engineId: 'motor_reglas_ap' as const, minimumVersion: '1.0.0', maximumVersion: '1.999.999' };

const SELECT_RULES = `SELECT TOP (1) texto FROM dbo.mat_parametro_valor WHERE version_id = @id AND codigo = @codigo`;

/** Convierte el JSON del motor guardado en la BD en el paquete que entrega el API. */
export function buildRulePackage(payload: unknown): RuleSetPackage {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ServiceError('unavailable', 'El motor de reglas guardado no es un objeto JSON.');
  }
  const version = /^AP-base-(\d+\.\d+\.\d+)$/.exec(String((payload as Record<string, unknown>).version))?.[1];
  if (!version) throw new ServiceError('unavailable', 'El motor de reglas guardado no tiene versión AP-base-x.y.z.');
  const digest = sha256(canonicalJson(payload));
  const pack: RuleSetPackage = {
    schemaVersion: '1.0',
    resourceType: 'clinical-rule-set',
    ruleSetId: `ap-reglas-${digest.slice(0, 16)}`,
    version,
    siteId: ALL_SITES,
    publishedAt: VALID_FROM,
    validFrom: VALID_FROM,
    validUntil: VALID_UNTIL,
    minimumAppVersion: '1.0.0',
    evaluatorCompatibility: EVALUATOR,
    digest: { algorithm: 'sha-256', value: digest },
    payload: payload as Record<string, unknown>,
  };
  try {
    validateRuleSet(pack);
  } catch {
    throw new ServiceError('unavailable', 'El motor de reglas guardado no cumple el esquema.');
  }
  return pack;
}

const reference = ({ ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility }: RuleSetPackage):
  RuleSetReference => ({ ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility });

export function createSqlRuleSource(client: SqlClient) {
  const current = async (): Promise<RuleSetPackage | null> => {
    const [row] = await client.query<{ texto: string | null }>(SELECT_RULES, [
      { name: 'id', type: 'uuid', value: AP_RULES_VERSION_ID },
      { name: 'codigo', type: 'text', value: AP_RULES_CODE },
    ]);
    if (!row?.texto) return null;
    let payload: unknown;
    try {
      payload = JSON.parse(row.texto);
    } catch {
      throw new ServiceError('unavailable', 'El motor de reglas guardado no es JSON válido.');
    }
    return buildRulePackage(payload);
  };
  const repository: RuleSetDependencies['repository'] = {
    async findCurrent(siteId) {
      const pack = await current();
      return pack && appliesToSite(pack.siteId, siteId) ? reference(pack) : null;
    },
    async findPackage(ruleSetId, siteId) {
      const pack = await current();
      return pack && pack.ruleSetId === ruleSetId && appliesToSite(pack.siteId, siteId) ? pack : null;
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
    /** El paquete se arma en el servidor: se comprueba su huella; no hay firma en este modo. */
    signatures: {
      async verify(pack: RuleSetPackage) {
        if (pack.digest.value !== sha256(canonicalJson(pack.payload))) {
          throw new ServiceError('unavailable', 'La huella de las reglas no coincide.');
        }
      },
    } satisfies RuleSetDependencies['signatures'],
    async isReady() {
      await client.query('SELECT TOP (0) version_id FROM dbo.mat_parametro_valor');
      return true;
    },
  };
}
