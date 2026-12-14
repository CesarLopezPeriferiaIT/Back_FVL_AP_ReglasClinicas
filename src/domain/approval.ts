/**
 * Approval record and role separation rule.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from './errors.js';

export interface ApprovalRecord {
  approverId: string;
  approvedAt: string;
  clinicalDecisionReference: string;
}

export function assertRoleSeparation(authorId: string, approverId: string, publisherId: string): void {
  if (new Set([authorId, approverId, publisherId]).size !== 3) {
    throw new ServiceError('forbidden', 'Autor, aprobador y publicador deben ser identidades distintas.');
  }
}
