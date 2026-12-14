/**
 * Read authorization rule for authenticated identities.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { AuthenticatedIdentity, AuthorizationPolicy } from '../application/ports.js';

export class AuthenticatedReadPolicy implements AuthorizationPolicy {
  assertCanRead(identity: AuthenticatedIdentity, siteId: string, _ruleSetId?: string): void {
    // siteId selects publication data. It is not an authorization constraint.
    void siteId;
    if (!identity.subject || !identity.installationId) {
      throw new ServiceError('unauthorized', 'La sesión de AP no está autenticada.');
    }
  }
}
