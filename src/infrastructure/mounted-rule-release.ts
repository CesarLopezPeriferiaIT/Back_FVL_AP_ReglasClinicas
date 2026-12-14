/**
 * Rule set publication read from a mounted file and verified by digest and signature.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { readFileSync } from 'node:fs';
import type { RuleSetDependencies } from '../application/ports.js';
import type { RuleSetPackage } from '../domain/rule-set.js';
import { ServiceError } from '../domain/errors.js';
import { validateRuleSet } from '../validation/rule-set-validator.js';
import { canonicalJson, loadTrust, sha256 } from './signed-release.js';

export function mountedRuleRelease(
  path: string,
  trustPath?: string,
  trustPolicy: 'pending' | 'signed' = 'signed',
) {
  if (trustPolicy === 'signed' && !trustPath) {
    throw new Error('Falta AP_RESOURCE_TRUST_PATH para publicar con firma.');
  }
  const trusted = trustPath ? loadTrust(trustPath) : undefined;
  const verify = (pack: RuleSetPackage) => {
    if (pack.digest.value.toLowerCase() !== sha256(canonicalJson(pack.payload))) {
      throw new ServiceError('unavailable', 'La huella de las reglas no coincide.');
    }
    if (trustPolicy === 'pending') return;
    if (!trusted) throw new ServiceError('unavailable', 'No está configurada la confianza de firma.');
    if (!pack.signature) throw new ServiceError('unavailable', 'La publicación firmada no incluye firma.');
    const { signature, ...manifest } = pack;
    const [header, payload, proof] = signature.compactJws.split('.');
    if (!header || !payload || !proof) throw new ServiceError('unavailable', 'JWS de reglas incompleto.');
    const protectedHeader: Record<string, unknown> | null = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    const expectedPayload = Buffer.from(canonicalJson(manifest)).toString('base64url');
    if (!protectedHeader || protectedHeader.alg !== 'EdDSA' || protectedHeader.kid !== signature.keyId ||
        Object.keys(protectedHeader).some((key) => !['alg', 'kid', 'typ'].includes(key)) || payload !== expectedPayload ||
        !trusted(signature.keyId, `${header}.${payload}`, Buffer.from(proof, 'base64url'))) {
      throw new ServiceError('unavailable', 'La firma o la huella de las reglas no coincide.');
    }
  };
  const records: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(records) || !records.length) throw new Error('Falta la publicación de reglas AP.');
  const entries = records.map((record) => {
    if (!record || typeof record.current !== 'boolean' ||
        (trustPolicy === 'signed' && (typeof record.approvalReference !== 'string' || !record.approvalReference.trim()))) {
      throw new Error('Cada paquete requiere estado actual y, en modo firmado, referencia de aprobación.');
    }
    const pack: unknown = record.package;
    validateRuleSet(pack);
    verify(pack);
    return { pack, current: record.current as boolean };
  });
  const keys = new Set<string>();
  const currentSites = new Set<string>();
  for (const { pack, current } of entries) {
    const key = JSON.stringify([pack.siteId, pack.ruleSetId]);
    if (keys.has(key) || (current && currentSites.has(pack.siteId))) {
      throw new Error('La publicación tiene paquetes o referencias vigentes duplicadas.');
    }
    keys.add(key);
    if (current) currentSites.add(pack.siteId);
  }
  const findPackage = async (id: string, site: string) =>
    entries.find(({ pack }) => pack.ruleSetId === id && pack.siteId === site)?.pack ?? null;
  return {
    repository: {
      findPackage,
      async findCurrent(site) {
        const pack = entries.find(({ pack, current }) => current && pack.siteId === site)?.pack;
        if (!pack) return null;
        const { ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility } = pack;
        return { ruleSetId, version, siteId, validFrom, validUntil, evaluatorCompatibility };
      },
    },
    artifacts: {
      async readPackage(id, version, site) {
        const pack = await findPackage(id, site);
        return pack?.version === version ? pack : null;
      },
    },
    signatures: { async verify(pack) { verify(pack); } },
  } satisfies Pick<RuleSetDependencies, 'repository' | 'artifacts' | 'signatures'>;
}
