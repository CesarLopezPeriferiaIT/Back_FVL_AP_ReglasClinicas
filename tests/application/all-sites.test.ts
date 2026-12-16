import assert from 'node:assert/strict';
import test from 'node:test';
import { getCurrentRuleSet } from '../../src/application/get-current-rule-set.js';
import { getRuleSetById } from '../../src/application/get-rule-set-by-id.js';
import { appliesToSite } from '../../src/domain/rule-set.js';
import { validateRuleSet } from '../../src/validation/rule-set-validator.js';
import { dependencies, ruleSet } from '../support/fixtures.js';

test('un paquete global (siteId "*") sirve a cualquier sede', async () => {
  const pack = ruleSet({ siteId: '*' });
  const reference = { ruleSetId: pack.ruleSetId, version: pack.version, siteId: '*', validFrom: pack.validFrom, validUntil: pack.validUntil, evaluatorCompatibility: pack.evaluatorCompatibility };
  const deps = dependencies({ repository: { findCurrent: async () => reference, findPackage: async () => pack }, artifacts: { readPackage: async () => pack } });
  assert.equal((await getCurrentRuleSet(deps, 'sede-norte', 't', 'k')).siteId, '*');
  assert.equal((await getRuleSetById(deps, pack.ruleSetId, 'sede-sur', 't', 'k')).siteId, '*');
  assert.equal(appliesToSite('*', 'x'), true);
  assert.equal(appliesToSite('a', 'b'), false);
});

test('el esquema acepta los bloques parametros y validaciones del motor 1.5.0', () => {
  const pack = ruleSet();
  validateRuleSet({ ...pack, payload: { ...pack.payload, parametros: { schema: 'fvl.ap.parametros.v1', version: 'AP-param-1.0.0' }, validaciones: {} } });
  assert.throws(() => validateRuleSet({ ...pack, payload: { ...pack.payload, desconocido: true } }), /Paquete inválido/);
});
