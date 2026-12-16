import assert from 'node:assert/strict';
import test from 'node:test';
import { createMssqlClient, isUniqueViolation, type MssqlDriver } from '../../src/infrastructure/sql/sql-client.js';

const config = { server: 'sqlserver', port: 1433, database: 'BD_CONTROL_PRENATAL', user: 'u', password: 'p', encrypt: true, trustServerCertificate: true };

function fakeDriver(options: { failConnect?: number; failRollback?: boolean } = {}) {
  const log: string[] = [];
  let connectFailures = options.failConnect ?? 0;
  const request = () => ({
    input(name: string, type: unknown, value: unknown) { log.push(`input ${name} ${String(type)} ${value instanceof Buffer ? 'buffer' : String(value)}`); return this; },
    async query(statement: string) { log.push(`query ${statement}`); return statement === 'vacía' ? {} : { recordset: [{ ok: 1 }] }; },
  });
  const pool = { request, async close() { log.push('close'); } };
  const driver: MssqlDriver = {
    UniqueIdentifier: 'uuid', NVarChar: (length) => `nvarchar(${length})`, DateTimeOffset: (scale) => `dto(${scale})`,
    VarBinary: (length) => `varbinary(${length})`, MAX: -1, ISOLATION_LEVEL: { SERIALIZABLE: 4 },
    ConnectionPool: class {
      constructor(value: unknown) { log.push(`pool ${JSON.stringify(value)}`); }
      async connect() {
        if (connectFailures-- > 0) throw new Error('sin conexión');
        return pool;
      }
    },
    Transaction: class {
      async begin(isolation: number) { log.push(`begin ${isolation}`); }
      request() { return request(); }
      async commit() { log.push('commit'); }
      async rollback() { log.push('rollback'); if (options.failRollback) throw new Error('rollback falló'); }
    },
  };
  return { driver, log };
}

test('consulta con tipos de parámetro y conexión diferida reutilizada', async () => {
  const { driver, log } = fakeDriver();
  const client = createMssqlClient(config, driver);
  const rows = await client.query('SELECT 1', [
    { name: 'id', type: 'uuid', value: 'a' }, { name: 't', type: 'text', value: 'x' },
    { name: 'd', type: 'datetimeoffset', value: new Date(0) }, { name: 'b', type: 'binary', value: Buffer.alloc(1) },
  ]);
  assert.deepEqual(rows, [{ ok: 1 }]);
  assert.deepEqual(await client.query('vacía'), []);
  assert.equal(log.filter((line) => line.startsWith('pool')).length, 1);
  assert.ok(log.includes('input id uuid a') && log.includes('input t nvarchar(-1) x') && log.includes('input b varbinary(32) buffer'));
  assert.ok(log.some((line) => line.startsWith('input d dto(3)')));
  assert.match(log[0]!, /"database":"BD_CONTROL_PRENATAL".*"encrypt":true/);
  await client.close();
  await client.close();
  assert.equal(log.filter((line) => line === 'close').length, 1);
});

test('transacción serializable: confirma o revierte, aunque el rollback falle', async () => {
  const { driver, log } = fakeDriver({ failRollback: true });
  const client = createMssqlClient(config, driver);
  assert.equal(await client.transaction(async (tx) => (await tx.query('UPDATE x')).length), 1);
  assert.ok(log.includes('begin 4') && log.includes('commit'));
  await assert.rejects(client.transaction(async (tx) => { await tx.query('INSERT y', [{ name: 'n', type: 'text', value: null }]); throw new Error('falla'); }), /falla/);
  assert.ok(log.includes('rollback'));
});

test('un fallo de conexión no queda en caché', async () => {
  const { driver } = fakeDriver({ failConnect: 1 });
  const client = createMssqlClient(config, driver);
  await assert.rejects(client.query('SELECT 1'), /sin conexión/);
  assert.deepEqual(await client.query('SELECT 1'), [{ ok: 1 }]);
});

test('reconoce violaciones de unicidad de SQL Server', () => {
  assert.equal(isUniqueViolation({ number: 2627 }), true);
  assert.equal(isUniqueViolation({ number: 2601 }), true);
  assert.equal(isUniqueViolation({ number: 547 }), false);
  assert.equal(isUniqueViolation(new Error('x')), false);
  assert.equal(isUniqueViolation(null), false);
});
