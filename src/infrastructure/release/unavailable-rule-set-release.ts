import { ServiceError } from '../../domain/errors.js';
import type { RuleSetReleasePort } from '../../application/ports.js';

export function createUnavailableRuleSetRelease(): RuleSetReleasePort {
  const unavailable = async (): Promise<never> => {
    throw new ServiceError('unavailable', 'El pipeline institucional de publicación no está configurado.');
  };
  return { saveDraft: unavailable, recordApproval: unavailable, publishAtomically: unavailable, revoke: unavailable };
}
