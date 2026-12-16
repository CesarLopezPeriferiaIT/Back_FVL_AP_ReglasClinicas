import sql from 'mssql';

/** Tipos de parámetro que usan los adaptadores de reglas. */
export type SqlParamType = 'uuid' | 'text' | 'datetimeoffset' | 'binary';

export interface SqlParam {
  readonly name: string;
  readonly type: SqlParamType;
  readonly value: string | Date | Buffer | null;
}

export interface SqlExecutor {
  query<T = Record<string, unknown>>(statement: string, params?: readonly SqlParam[]): Promise<T[]>;
}

export interface SqlClient extends SqlExecutor {
  transaction<T>(work: (executor: SqlExecutor) => Promise<T>): Promise<T>;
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
interface TransactionPort { begin(isolation: number): Promise<unknown>; request(): RequestPort; commit(): Promise<void>; rollback(): Promise<void> }

/** Lo que el adaptador necesita de `mssql`; permite probarlo sin servidor. */
export interface MssqlDriver {
  readonly UniqueIdentifier: unknown;
  readonly NVarChar: (length: number) => unknown;
  readonly DateTimeOffset: (scale: number) => unknown;
  readonly VarBinary: (length: number) => unknown;
  readonly MAX: number;
  readonly ISOLATION_LEVEL: { readonly SERIALIZABLE: number };
  readonly ConnectionPool: new (config: unknown) => { connect(): Promise<unknown> };
  readonly Transaction: new (pool: unknown) => unknown;
}

const typeOf = (driver: MssqlDriver, type: SqlParamType): unknown => {
  switch (type) {
    case 'uuid': return driver.UniqueIdentifier;
    case 'text': return driver.NVarChar(driver.MAX);
    case 'datetimeoffset': return driver.DateTimeOffset(3);
    case 'binary': return driver.VarBinary(32);
  }
};

const run = async <T>(driver: MssqlDriver, request: RequestPort, statement: string, params: readonly SqlParam[]) => {
  for (const param of params) request.input(param.name, typeOf(driver, param.type), param.value);
  const result = await request.query<T>(statement);
  return result.recordset ?? [];
};

/** Cliente `mssql` con conexión diferida; las transacciones son SERIALIZABLE. */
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
    async query(statement, params = []) {
      return run(driver, (await connect()).request(), statement, params);
    },
    async transaction(work) {
      const tx = new driver.Transaction(await connect()) as TransactionPort;
      await tx.begin(driver.ISOLATION_LEVEL.SERIALIZABLE);
      try {
        const result = await work({ query: (statement, params = []) => run(driver, tx.request(), statement, params) });
        await tx.commit();
        return result;
      } catch (error) {
        await tx.rollback().catch(() => undefined);
        throw error;
      }
    },
    async close() {
      const current = pool;
      pool = undefined;
      if (current) await (await current).close();
    },
  };
}

/** Violación de unicidad de SQL Server (2601 índice único, 2627 restricción única). */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'number' in error &&
  ((error as { number: unknown }).number === 2601 || (error as { number: unknown }).number === 2627);
