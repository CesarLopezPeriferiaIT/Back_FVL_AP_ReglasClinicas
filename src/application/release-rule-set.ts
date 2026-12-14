/**
 * Use cases that save a rule set draft and publish it.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { assertRoleSeparation } from '../domain/approval.js';
import { ServiceError } from '../domain/errors.js';
import type { RuleSetPackage } from '../domain/rule-set.js';
import type { RuleSetReleasePort } from './ports.js';
import { validateRuleSet } from '../validation/rule-set-validator.js';

export interface ReleaseActors {
  authorId: string;
  approverId: string;
  publisherId: string;
}

export async function saveRuleSetDraft(
  release: RuleSetReleasePort,
  ruleSet: RuleSetPackage,
  authorId: string,
): Promise<void> {
  validateRuleSet(ruleSet);
  await release.saveDraft(ruleSet, authorId);
}

export async function publishRuleSet(
  release: RuleSetReleasePort,
  ruleSet: RuleSetPackage,
  actors: ReleaseActors,
  clinicalApprovalReference: string,
  signatureVerifier: (value: RuleSetPackage) => Promise<void>,
): Promise<void> {
  assertRoleSeparation(actors.authorId, actors.approverId, actors.publisherId);
  if (!clinicalApprovalReference.trim()) {
    throw new ServiceError('forbidden', 'La publicación requiere una referencia de aprobación clínica.');
  }
  validateRuleSet(ruleSet);
  await signatureVerifier(ruleSet);
  const publication = {
    ruleSetId: ruleSet.ruleSetId,
    version: ruleSet.version,
    siteId: ruleSet.siteId,
    status: 'published' as const,
    artifactDigest: ruleSet.digest.value,
    approvedBy: actors.approverId,
    publishedBy: actors.publisherId,
    publishedAt: ruleSet.publishedAt,
  };
  await release.publishAtomically(ruleSet, publication);
}
