/**
 * Environment configuration and trust policy parsing for the rules service.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../domain/errors.js';
import type { SqlConnectionConfig } from '../infrastructure/sql/sql-client.js';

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

const SQL_KEYS = ['AP_RULES_SQL_SERVER', 'AP_RULES_SQL_DATABASE', 'AP_RULES_SQL_USER', 'AP_RULES_SQL_PASSWORD'] as const;

const flag = (value: string | undefined, fallback: boolean, name: string): boolean => {
  if (value === undefined || value === '') return fallback;
  if (value === 'true' || value === 'false') return value === 'true';
  throw new ServiceError('invalid', `La variable ${name} debe ser true o false.`);
};

/**
 * Conexión a `BD_CONTROL_PRENATAL` para leer y publicar paquetes en `mat_parametro_*`.
 * Sin ninguna variable AP_RULES_SQL_* el servicio sigue en su modo anterior (archivo montado).
 */
export function readSqlConfig(source: NodeJS.ProcessEnv = process.env): SqlConnectionConfig | undefined {
  const present = SQL_KEYS.filter((key) => source[key]);
  if (present.length === 0) return undefined;
  if (present.length !== SQL_KEYS.length) {
    throw new ServiceError('invalid', `Faltan variables de SQL: ${SQL_KEYS.filter((key) => !source[key]).join(', ')}.`);
  }
  return {
    server: source.AP_RULES_SQL_SERVER as string,
    port: positiveInteger(source.AP_RULES_SQL_PORT, 1433, 'PORT'),
    database: source.AP_RULES_SQL_DATABASE as string,
    user: source.AP_RULES_SQL_USER as string,
    password: source.AP_RULES_SQL_PASSWORD as string,
    encrypt: flag(source.AP_RULES_SQL_ENCRYPT, true, 'AP_RULES_SQL_ENCRYPT'),
    trustServerCertificate: flag(source.AP_RULES_SQL_TRUST_SERVER_CERTIFICATE, false, 'AP_RULES_SQL_TRUST_SERVER_CERTIFICATE'),
  };
}
