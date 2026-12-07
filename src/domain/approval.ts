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
