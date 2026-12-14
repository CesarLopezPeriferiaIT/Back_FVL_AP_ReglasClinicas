/**
 * Signature verifier that fails closed when not configured.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../../domain/errors.js';
import type { PackageSignatureVerifier } from '../../application/ports.js';

export function createUnavailableSignatureVerifier(): PackageSignatureVerifier {
  return {
    verify: async () => {
      throw new ServiceError('unavailable', 'No hay trust anchor ni verificador criptográfico institucional configurado.');
    },
  };
}
