import assert from 'node:assert/strict';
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
