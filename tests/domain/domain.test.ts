import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRoleSeparation } from '../../src/domain/approval.js';
import { ServiceError } from '../../src/domain/errors.js';
import { AuthenticatedReadPolicy } from '../../src/identity/authorization-policy.js';

test('role separation accepts distinct actors and rejects a collision', () => {
  assert.doesNotThrow(() => assertRoleSeparation('author', 'approver', 'publisher'));
  assert.throws(() => assertRoleSeparation('same', 'same', 'publisher'), ServiceError);
});

test('authenticated AP users can read for every site context without role grants', () => {
  const policy = new AuthenticatedReadPolicy();
  const identity = { subject: 'u', installationId: 'install', requestId: 'request' };
  assert.doesNotThrow(() => policy.assertCanRead(identity, 's1'));
  assert.doesNotThrow(() => policy.assertCanRead(identity, 's2'));
});
