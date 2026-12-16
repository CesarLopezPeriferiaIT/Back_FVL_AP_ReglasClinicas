/**
 * Use case that returns the current rule set reference for a site.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { RuleSetDependencies } from './ports.js';
import { appliesToSite } from '../domain/rule-set.js';

export async function getCurrentRuleSet(
  dependencies: RuleSetDependencies,
  siteId: string,
  bearerToken: string | undefined,
  apiKey: string | undefined,
) {
  const identity = await dependencies.identity.authenticate(bearerToken, apiKey, siteId);
  dependencies.authorization.assertCanRead(identity, siteId);
  const reference = await dependencies.repository.findCurrent(siteId);
  if (!reference || !appliesToSite(reference.siteId, siteId)) throw new ServiceError('not-found', 'No hay un paquete vigente disponible para la sede.');

  const now = Date.now();
  if (!(Date.parse(reference.validFrom) <= now && now <= Date.parse(reference.validUntil))) {
    throw new ServiceError('expired', 'El paquete está fuera de su vigencia.');
  }
  const ruleSet = await dependencies.artifacts.readPackage(reference.ruleSetId, reference.version, siteId);
  if (!ruleSet || ruleSet.siteId !== reference.siteId || ruleSet.ruleSetId !== reference.ruleSetId ||
      ruleSet.version !== reference.version || ruleSet.validFrom !== reference.validFrom ||
      ruleSet.validUntil !== reference.validUntil) {
    throw new ServiceError('unavailable', 'El artefacto no corresponde a la referencia publicada.');
  }
  await dependencies.signatures.verify(ruleSet);
  await dependencies.audit.recordRead(identity.subject, siteId, reference.ruleSetId);
  return reference;
}
