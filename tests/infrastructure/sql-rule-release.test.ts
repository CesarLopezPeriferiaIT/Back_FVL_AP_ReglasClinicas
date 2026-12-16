import assert from 'node:assert/strict';
import test from 'node:test';
import type { SqlClient, SqlParam } from '../../src/infrastructure/sql/sql-client.js';
import { canonicalJson, sha256 } from '../../src/infrastructure/signed-release.js';
import { AP_RULES_CODE, AP_RULES_VERSION_ID, buildRulePackage, createSqlRuleSource } from '../../src/infrastructure/sql/sql-rule-release.js';
import { ruleSet } from '../support/fixtures.js';

const motor = (version = 'AP-base-1.3.0', umbral = 259) => ({ ...ruleSet().payload, version, reglas: [{ id: 'AP-006', umbral }] });

function fakeSql(texto: string | null | undefined) {
  const calls: { statement: string; params: readonly SqlParam[] }[] = [];
  const client: SqlClient = {
    async query<T>(statement: string, params: readonly SqlParam[] = []) {
      calls.push({ statement, params });
      if (statement.startsWith('SELECT TOP (0)')) return [] as T[];
      return (texto === undefined ? [] : [{ texto }]) as T[];
    },
    async close() {},
  };
  return { client, calls };
}

test('entrega el motor guardado como paquete global, con huella e id derivado del contenido', async () => {
  const payload = motor();
  const { client, calls } = fakeSql(JSON.stringify(payload));
  const source = createSqlRuleSource(client);
  const current = await source.repository.findCurrent('cualquier-sede');
  const digest = sha256(canonicalJson(payload));
  assert.deepEqual(current, {
    ruleSetId: `ap-reglas-${digest.slice(0, 16)}`, version: '1.3.0', siteId: '*',
    validFrom: '2026-01-01T00:00:00.000Z', validUntil: '2100-01-01T00:00:00.000Z',
    evaluatorCompatibility: { engineId: 'motor_reglas_ap', minimumVersion: '1.0.0', maximumVersion: '1.999.999' },
  });
  assert.deepEqual(calls[0]?.params, [{ name: 'id', type: 'uuid', value: AP_RULES_VERSION_ID }, { name: 'codigo', type: 'text', value: AP_RULES_CODE }]);
  const pack = await source.repository.findPackage(current!.ruleSetId, 'otra-sede');
  assert.deepEqual(pack?.payload, payload);
  assert.equal(pack?.digest.value, digest);
  await source.signatures.verify(pack!);
  assert.equal((await source.artifacts.readPackage(current!.ruleSetId, '1.3.0', 's'))?.ruleSetId, current!.ruleSetId);
  assert.equal(await source.artifacts.readPackage(current!.ruleSetId, '9.9.9', 's'), null);
  assert.equal(await source.repository.findPackage('ap-reglas-anterior', 's'), null);
  assert.equal(await source.isReady(), true);
});

test('cambiar un valor en la fila cambia el id: la app sabe que debe descargar', async () => {
  const before = buildRulePackage(motor('AP-base-1.3.0', 259));
  const after = buildRulePackage(motor('AP-base-1.3.0', 280));
  assert.notEqual(before.ruleSetId, after.ruleSetId);
  assert.equal(buildRulePackage(motor('AP-base-1.3.0', 259)).ruleSetId, before.ruleSetId);
});

test('sin fila, con JSON dañado, sin versión o fuera de esquema', async () => {
  assert.equal(await createSqlRuleSource(fakeSql(undefined).client).repository.findCurrent('s'), null);
  assert.equal(await createSqlRuleSource(fakeSql(null).client).repository.findPackage('x', 's'), null);
  await assert.rejects(createSqlRuleSource(fakeSql('{roto').client).repository.findCurrent('s'), /no es JSON válido/);
  assert.throws(() => buildRulePackage([]), /no es un objeto JSON/);
  assert.throws(() => buildRulePackage({ ...motor(), version: '1.3' }), /AP-base-x.y.z/);
  assert.throws(() => buildRulePackage({ version: 'AP-base-1.0.0' }), /no cumple el esquema/);
  const source = createSqlRuleSource(fakeSql(JSON.stringify(motor())).client);
  const pack = buildRulePackage(motor());
  await assert.rejects(source.signatures.verify({ ...pack, payload: { ...pack.payload, reglas: [{ id: 'AP-006', umbral: 1 }] } }), /huella/);
});
