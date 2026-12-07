export type ServiceErrorCode =
  | 'unavailable'
  | 'unauthorized'
  | 'forbidden'
  | 'invalid'
  | 'incompatible'
  | 'expired'
  | 'revoked'
  | 'not-found';

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}
