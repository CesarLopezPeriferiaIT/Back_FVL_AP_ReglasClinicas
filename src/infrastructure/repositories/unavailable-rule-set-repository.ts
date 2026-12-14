/**
 * Rule set repository that fails closed when not configured.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../../domain/errors.js';
import type { RuleSetRepository } from '../../application/ports.js';

export function createUnavailableRuleSetRepository(): RuleSetRepository {
  const unavailable = async (): Promise<never> => {
    throw new ServiceError('unavailable', 'El repositorio institucional de paquetes no está configurado.');
  };
  return { findCurrent: unavailable, findPackage: unavailable };
}
