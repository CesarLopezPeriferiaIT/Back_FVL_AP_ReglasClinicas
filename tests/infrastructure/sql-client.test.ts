import assert from 'node:assert/strict';
import test from 'node:test';
import { createMssqlClient, type MssqlDriver } from '../../src/infrastructure/sql/sql-client.js';

const config = { server: 'sqlserver', port: 1433, database: 'BD_CONTROL_PRENATAL', user: 'u', password: 'p', encrypt: true, trustServerCertificate: true };

function fakeDriver(failConnect = 0) {
  const log: string[] = [];
  let failures = failConnect;
  const request = () => ({
    input(name: string, type: unknown, value: unknown) { log.push(`input ${name} ${String(type)} ${String(value)}`); return this; },
    async query(statement: string) { log.push(`query ${statement}`); return statement === 'vacía' ? {} : { recordset: [{ ok: 1 }] }; },
  });
  const driver: MssqlDriver = {
    UniqueIdentifier: 'uuid', NVarChar: (length) => `nvarchar(${length})`, MAX: -1,
    ConnectionPool: class {
      constructor(value: unknown) { log.push(`pool ${JSON.stringify(value)}`); }
      async connect() {
        if (failures-- > 0) throw new Error('sin conexión');
        return { request, async close() { log.push('close'); } };
      }
    },
  };
  return { driver, log };
}

test('consulta con parámetros y conexión diferida reutilizada', async () => {
  const { driver, log } = fakeDriver();
  const client = createMssqlClient(config, driver);
  assert.deepEqual(await client.query('SELECT 1', [{ name: 'id', type: 'uuid', value: 'a' }, { name: 't', type: 'text', value: 'x' }]), [{ ok: 1 }]);
  assert.deepEqual(await client.query('vacía'), []);
  assert.equal(log.filter((line) => line.startsWith('pool')).length, 1);
  assert.ok(log.includes('input id uuid a') && log.includes('input t nvarchar(-1) x'));
  assert.match(log[0]!, /"database":"BD_CONTROL_PRENATAL".*"encrypt":true/);
  await client.close();
  await client.close();
  assert.equal(log.filter((line) => line === 'close').length, 1);
});

test('un fallo de conexión no queda en caché', async () => {
  const client = createMssqlClient(config, fakeDriver(1).driver);
  await assert.rejects(client.query('SELECT 1'), /sin conexión/);
  assert.deepEqual(await client.query('SELECT 1'), [{ ok: 1 }]);
});
