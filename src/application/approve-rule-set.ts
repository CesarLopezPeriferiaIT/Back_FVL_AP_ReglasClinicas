/**
 * Use case that records the approval of a rule set with role separation.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { ApprovalRecord } from '../domain/approval.js';
import type { RuleSetReleasePort } from './ports.js';
import type { RuleSetPackage } from '../domain/rule-set.js';
import { validateRuleSet } from '../validation/rule-set-validator.js';

export async function approveRuleSet(
  release: RuleSetReleasePort,
  ruleSet: RuleSetPackage,
  authorId: string,
  approval: ApprovalRecord,
): Promise<void> {
  validateRuleSet(ruleSet);
  if (!authorId.trim() || !approval.approverId.trim() || authorId === approval.approverId) {
    throw new ServiceError('forbidden', 'El autor y el aprobador clínico deben ser identidades distintas.');
  }
  if (!approval.clinicalDecisionReference.trim()) {
    throw new ServiceError('forbidden', 'La aprobación debe indicar una referencia de decisión clínica.');
  }
  await release.recordApproval(ruleSet.ruleSetId, ruleSet.version, approval);
}
