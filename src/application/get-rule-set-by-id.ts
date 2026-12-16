/**
 * Use case that returns a verified rule set package by identifier.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { RuleSetDependencies } from './ports.js';
import { appliesToSite } from '../domain/rule-set.js';

export async function getRuleSetById(
  dependencies: RuleSetDependencies,
  ruleSetId: string,
  siteId: string,
  bearerToken: string | undefined,
  apiKey: string | undefined,
) {
  const identity = await dependencies.identity.authenticate(bearerToken, apiKey, siteId, ruleSetId);
  dependencies.authorization.assertCanRead(identity, siteId, ruleSetId);
  const ruleSet = await dependencies.repository.findPackage(ruleSetId, siteId);
  if (!ruleSet || !appliesToSite(ruleSet.siteId, siteId) || ruleSet.ruleSetId !== ruleSetId) {
    throw new ServiceError('not-found', 'No existe un paquete publicado para la sede solicitada.');
  }
  const now = Date.now();
  if (!(Date.parse(ruleSet.validFrom) <= now && now <= Date.parse(ruleSet.validUntil))) {
    throw new ServiceError('expired', 'El paquete está fuera de su vigencia.');
  }
  await dependencies.signatures.verify(ruleSet);
  await dependencies.audit.recordRead(identity.subject, siteId, ruleSetId);
  return ruleSet;
}
