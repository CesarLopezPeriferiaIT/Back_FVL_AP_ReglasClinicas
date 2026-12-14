/**
 * Use case that revokes a published rule set.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { RevocationRecord } from '../domain/revocation.js';
import type { RuleSetReleasePort } from './ports.js';

export async function revokeRuleSet(release: RuleSetReleasePort, revocation: RevocationRecord): Promise<void> {
  if (!revocation.reasonCode.trim() || !revocation.revokedBy.trim()) {
    throw new ServiceError('invalid', 'La revocación debe registrar responsable y motivo.');
  }
  await release.revoke(revocation);
}
