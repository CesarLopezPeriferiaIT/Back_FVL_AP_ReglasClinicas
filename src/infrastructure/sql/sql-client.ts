import sql from 'mssql';

/** Tipos de parámetro que usan las consultas de reglas. */
export type SqlParamType = 'uuid' | 'text';

export interface SqlParam {
  readonly name: string;
  readonly type: SqlParamType;
  readonly value: string | null;
}

export interface SqlClient {
  query<T = Record<string, unknown>>(statement: string, params?: readonly SqlParam[]): Promise<T[]>;
  close(): Promise<void>;
}

export interface SqlConnectionConfig {
  readonly server: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  readonly encrypt: boolean;
  readonly trustServerCertificate: boolean;
}

interface RequestPort {
  input(name: string, type: unknown, value: unknown): RequestPort;
  query<T>(statement: string): Promise<{ recordset?: T[] }>;
}
interface PoolPort { request(): RequestPort; close(): Promise<void> }

/** Lo que el cliente necesita de `mssql`; permite probarlo sin servidor. */
export interface MssqlDriver {
  readonly UniqueIdentifier: unknown;
  readonly NVarChar: (length: number) => unknown;
  readonly MAX: number;
  readonly ConnectionPool: new (config: unknown) => { connect(): Promise<unknown> };
}

/** Cliente `mssql` de solo lectura con conexión diferida. */
export function createMssqlClient(
  config: SqlConnectionConfig,
  driver: MssqlDriver = sql as unknown as MssqlDriver,
): SqlClient {
  let pool: Promise<PoolPort> | undefined;
  const connect = () => {
    pool ??= new driver.ConnectionPool({
      server: config.server, port: config.port, database: config.database,
      user: config.user, password: config.password,
      options: { encrypt: config.encrypt, trustServerCertificate: config.trustServerCertificate },
    }).connect().then((value) => value as PoolPort).catch((error: unknown) => {
      pool = undefined;
      throw error;
    });
    return pool;
  };
  return {
    async query<T>(statement: string, params: readonly SqlParam[] = []) {
      const request = (await connect()).request();
      for (const param of params) {
        request.input(param.name, param.type === 'uuid' ? driver.UniqueIdentifier : driver.NVarChar(driver.MAX), param.value);
      }
      return (await request.query<T>(statement)).recordset ?? [];
    },
    async close() {
      const current = pool;
      pool = undefined;
      if (current) await (await current).close();
    },
  };
}
