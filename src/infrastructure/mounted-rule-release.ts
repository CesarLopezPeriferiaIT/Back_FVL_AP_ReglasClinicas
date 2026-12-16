/**
 * Rule set publication read from a mounted file and verified by digest and signature.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { readFileSync } from 'node:fs';
import type { RuleSetDependencies } from '../application/ports.js';
import { validateRuleSet } from '../validation/rule-set-validator.js';
import { createPackageVerifier } from './signed-release.js';
import { appliesToSite } from '../domain/rule-set.js';

export function mountedRuleRelease(
  path: string,
  trustPath?: string,
  trustPolicy: 'pending' | 'signed' = 'signed',
) {
  const verify = createPackageVerifier(trustPolicy, trustPath);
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
    entries.find(({ pack }) => pack.ruleSetId === id && appliesToSite(pack.siteId, site))?.pack ?? null;
  return {
    repository: {
      findPackage,
      async findCurrent(site) {
        const pack = entries.find(({ pack, current }) => current && appliesToSite(pack.siteId, site))?.pack;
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
