/**
 * Environment configuration and trust policy parsing for the rules service.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';

export interface Environment {
  nodeEnv: string;
  host: string;
  port: number;
  requestTimeoutMs: number;
  servicePrefix: string;
  authorizationFacadeUrl: string | undefined;
  resourceTrustPolicy?: 'pending' | 'signed';
}

export function parseResourceTrustPolicy(value: string | undefined): 'pending' | 'signed' {
  if (value === undefined || value === '' || value === 'signed') return 'signed';
  if (value === 'pending') return 'pending';
  if (value === 'signed') return 'signed';
  throw new ServiceError('invalid', 'AP_RESOURCE_TRUST_POLICY debe ser pending o signed.');
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 65535 && name === 'PORT') {
    throw new ServiceError('invalid', `La variable ${name} debe ser un entero positivo válido.`);
  }
  return parsed;
}

export function readEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  const servicePrefix = source.SERVICE_PREFIX ?? '';
  if (servicePrefix !== '' && !/^\/[a-z0-9/-]*[a-z0-9-]$/.test(servicePrefix)) {
    throw new ServiceError('invalid', 'SERVICE_PREFIX debe ser vacío o una ruta absoluta sin barra final.');
  }
  return {
    nodeEnv: source.NODE_ENV ?? 'development',
    host: source.HOST ?? '0.0.0.0',
    port: positiveInteger(source.PORT, 3000, 'PORT'),
    requestTimeoutMs: positiveInteger(source.REQUEST_TIMEOUT_MS, 5000, 'REQUEST_TIMEOUT_MS'),
    servicePrefix,
    authorizationFacadeUrl: source.AUTHORIZATION_FACADE_URL,
  };
}
