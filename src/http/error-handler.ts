/**
 * HTTP error middleware that maps failures to the message, error, code, data structure.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import type { ErrorRequestHandler, Request, Response } from 'express';
import { ServiceError } from '../domain/errors.js';

const statusByCode: Record<string, number> = {
  unauthorized: 401,
  forbidden: 403,
  'not-found': 404,
  revoked: 404,
  expired: 404,
  invalid: 400,
  incompatible: 404,
  unavailable: 503,
};

export function sendFailure(response: Response, request: Request, error: unknown): void {
  const serviceError = error instanceof ServiceError
    ? error
    : new ServiceError('unavailable', 'No fue posible atender la solicitud.');
  const status = statusByCode[serviceError.code] ?? 503;
  response.status(status).json({
    message: status >= 500 ? 'Servicio temporalmente no disponible.' : serviceError.message,
    error: true,
    code: serviceError.code.toUpperCase().replaceAll('-', '_'),
    data: null,
  });
  void request;
}

export const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  sendFailure(response, request, error);
};
