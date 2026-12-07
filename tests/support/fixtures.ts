import type { RuleSetDependencies } from '../../src/application/ports.js';
import type { RuleSetPackage } from '../../src/domain/rule-set.js';

export function ruleSet(overrides: Partial<RuleSetPackage> = {}): RuleSetPackage {
  const validFrom = new Date(Date.now() - 60_000).toISOString();
  const validUntil = new Date(Date.now() + 60_000).toISOString();
  return {
    schemaVersion: '1.0', resourceType: 'clinical-rule-set', ruleSetId: 'synthetic-set-1', version: '1.0.0',
    siteId: 'synthetic-site-1', publishedAt: new Date().toISOString(), validFrom, validUntil, minimumAppVersion: '1.0.0',
    evaluatorCompatibility: { engineId: 'motor_reglas_ap', minimumVersion: '1.0.0', maximumVersion: '1.0.0' },
    digest: { algorithm: 'sha-256', value: 'a'.repeat(64) },
    signature: { profile: 'jcs-jws', keyId: 'test-key', compactJws: 'a.b.c' },
    payload: { version: 'AP-base-1.0.0', pantallaInicial: 'P-test', campos: { dato: { etiqueta: 'Dato', tipo: 'booleano', requerido: false } }, pantallas: { 'P-test': { titulo: 'Prueba', campos: ['dato'] } }, reglas: [{}], reglaPorDefecto: {}, casos: [{}] },
    ...overrides,
  };
}

export function dependencies(overrides: Partial<RuleSetDependencies> = {}): RuleSetDependencies {
  const pack = ruleSet();
  return {
    isReady: async () => true,
    repository: { findCurrent: async () => ({ ruleSetId: pack.ruleSetId, version: pack.version, siteId: pack.siteId, validFrom: pack.validFrom, validUntil: pack.validUntil, evaluatorCompatibility: pack.evaluatorCompatibility }), findPackage: async () => pack },
    artifacts: { readPackage: async () => pack },
    identity: { authenticate: async () => ({ subject: 'synthetic-user', installationId: 'synthetic-installation', requestId: 'synthetic-request' }) },
    authorization: { assertCanRead: () => undefined }, signatures: { verify: async () => undefined }, audit: { recordRead: async () => undefined },
    release: { saveDraft: async () => undefined, recordApproval: async () => undefined, publishAtomically: async () => undefined, revoke: async () => undefined },
    ...overrides,
  };
}
