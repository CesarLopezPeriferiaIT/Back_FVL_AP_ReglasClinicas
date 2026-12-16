import assert from 'node:assert/strict';
import test from 'node:test';
import { readSqlConfig } from '../../src/config/environment.js';

const base = { AP_RULES_SQL_SERVER: 'sqlserver', AP_RULES_SQL_DATABASE: 'BD_CONTROL_PRENATAL', AP_RULES_SQL_USER: 'fvl_rules', AP_RULES_SQL_PASSWORD: 'x' };

test('sin variables SQL conserva el modo anterior', () => {
  assert.equal(readSqlConfig({}), undefined);
});

test('lee la conexión con valores seguros por defecto', () => {
  assert.deepEqual(readSqlConfig(base), { server: 'sqlserver', port: 1433, database: 'BD_CONTROL_PRENATAL', user: 'fvl_rules', password: 'x', encrypt: true, trustServerCertificate: false });
  const local = readSqlConfig({ ...base, AP_RULES_SQL_PORT: '14330', AP_RULES_SQL_ENCRYPT: 'false', AP_RULES_SQL_TRUST_SERVER_CERTIFICATE: 'true' });
  assert.equal(local?.port, 14330);
  assert.equal(local?.encrypt, false);
  assert.equal(local?.trustServerCertificate, true);
});

test('rechaza configuraciones incompletas o banderas inválidas', () => {
  assert.throws(() => readSqlConfig({ AP_RULES_SQL_SERVER: 'x' }), /Faltan variables de SQL/);
  assert.throws(() => readSqlConfig({ ...base, AP_RULES_SQL_ENCRYPT: 'si' }), /true o false/);
});
