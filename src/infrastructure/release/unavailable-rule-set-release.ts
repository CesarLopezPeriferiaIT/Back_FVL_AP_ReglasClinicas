/**
 * Rule set release port that fails closed when not configured.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../../domain/errors.js';
import type { RuleSetReleasePort } from '../../application/ports.js';

export function createUnavailableRuleSetRelease(): RuleSetReleasePort {
  const unavailable = async (): Promise<never> => {
    throw new ServiceError('unavailable', 'El pipeline institucional de publicación no está configurado.');
  };
  return { saveDraft: unavailable, recordApproval: unavailable, publishAtomically: unavailable, revoke: unavailable };
}
