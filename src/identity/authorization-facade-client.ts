/**
 * Client that validates the user session against the Login authorization facade.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { AuthenticatedIdentity, IdentityPort } from '../application/ports.js';

function isSessionContext(value: unknown): value is {
  readonly subject: string;
  readonly installationId: string;
  readonly activeSiteId: string;
} {
  if (typeof value !== 'object' || value === null) return false;
  const data = value as Record<string, unknown>;
  return typeof data['subject'] === 'string' && data['subject'].trim().length > 0
    && typeof data['installationId'] === 'string' && data['installationId'].trim().length > 0
    && typeof data['activeSiteId'] === 'string' && data['activeSiteId'].trim().length > 0;
}

export class AuthorizationFacadeClient implements IdentityPort {
  constructor(
    endpoint: URL,
    private readonly requestTimeoutMs: number,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash) {
      throw new ServiceError('unavailable', 'La fachada de identidad requiere una base HTTPS institucional.');
    }
    this.endpoint = new URL(endpoint.href.endsWith('/') ? endpoint.href : `${endpoint.href}/`);
  }

  private readonly endpoint: URL;

  async authenticate(
    bearerToken: string | undefined,
    apiKey: string | undefined,
    siteId: string,
    ruleSetId?: string,
  ): Promise<AuthenticatedIdentity> {
    void siteId;
    void ruleSetId;
    if (!bearerToken || !apiKey) throw new ServiceError('unauthorized', 'Se requieren bearer y X-API-Key.');
    const requestId = crypto.randomUUID();
    let response: Response;
    try {
      response = await this.fetcher(new URL('authorization/session-context', this.endpoint), {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'X-API-Key': apiKey,
          'X-Request-Id': requestId,
        },
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch {
      throw new ServiceError('unavailable', 'No fue posible validar la sesión institucional.');
    }
    if (response.status === 401) throw new ServiceError('unauthorized', 'La sesión no está vigente.');
    if (response.status === 403) throw new ServiceError('forbidden', 'La instalación o la cuenta no está habilitada.');
    if (!response.ok) throw new ServiceError('unavailable', 'El servicio institucional de identidad no está disponible.');
    const payload: unknown = await response.json().catch(() => null);
    if (!isSessionContext(payload)) throw new ServiceError('unavailable', 'La respuesta institucional no cumple el contrato.');
    return {
      subject: payload['subject'],
      installationId: payload['installationId'],
      requestId,
    };
  }
}
