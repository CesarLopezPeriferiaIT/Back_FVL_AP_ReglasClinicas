import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { validateRuleSet } from '../../src/validation/rule-set-validator.js';
import { ServiceError } from '../../src/domain/errors.js';
import { ruleSet } from '../support/fixtures.js';

test('accepts a structurally valid synthetic package', () => {
  assert.doesNotThrow(() => validateRuleSet(ruleSet()));
});

test('rejects missing fields, unknown wrapper fields and invalid time windows', () => {
  assert.throws(() => validateRuleSet({}), ServiceError);
  assert.throws(() => validateRuleSet({ ...ruleSet(), unknown: true }), ServiceError);
  const valid = ruleSet();
  assert.throws(() => validateRuleSet({ ...valid, validFrom: valid.validUntil }), ServiceError);
  assert.throws(() => validateRuleSet({ ...valid, publishedAt: 'bad-date' }), ServiceError);
});

test('rejects an invalid motor payload and signature representation', () => {
  const valid = ruleSet();
  assert.throws(() => validateRuleSet({ ...valid, payload: { ...valid.payload, version: 'unknown' } }), ServiceError);
  assert.throws(() => validateRuleSet({ ...valid, signature: { ...valid.signature, compactJws: 'not-jws' } }), ServiceError);
});

// HU-34: el paquete publica la sección `parametros`; la app valida rangos, el servicio su identidad.
test('accepts versioned clinical parameters and rejects an unknown schema or version', () => {
  const valid = ruleSet();
  const parametros = { schema: 'fvl.ap.parametros.v1', version: 'AP-param-1.0.0', posparto: { intervalo_min: 15 } };
  assert.doesNotThrow(() => validateRuleSet({ ...valid, payload: { ...valid.payload, parametros } }));
  for (const invalid of [{ ...parametros, schema: 'otro' }, { ...parametros, version: '1.0.0' }, { schema: parametros.schema }, 'x']) {
    assert.throws(() => validateRuleSet({ ...valid, payload: { ...valid.payload, parametros: invalid } }), ServiceError);
  }
});

test('accepts the bundled motor payload when the workspace provides it', (context) => {
  const path = '../motor_reglas_ap/reglas/reglas_ap.json';
  if (!existsSync(path)) return context.skip('motor_reglas_ap no está junto al servicio');
  const payload: unknown = JSON.parse(readFileSync(path, 'utf8'));
  assert.doesNotThrow(() => validateRuleSet({ ...ruleSet(), payload }));
});
