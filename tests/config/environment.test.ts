import assert from 'node:assert/strict';
import test from 'node:test';
import { readEnvironment } from '../../src/config/environment.js';
import { ServiceError } from '../../src/domain/errors.js';

test('reads defaults and valid supplied values', () => {
  assert.deepEqual(readEnvironment({}), { nodeEnv: 'development', host: '0.0.0.0', port: 3000, requestTimeoutMs: 5000, servicePrefix: '', authorizationFacadeUrl: undefined });
  assert.equal(readEnvironment({ PORT: '8080', REQUEST_TIMEOUT_MS: '9000', SERVICE_PREFIX: '/backend/dev/v1' }).port, 8080);
});

test('rejects invalid port, timeout and prefix', () => {
  assert.throws(() => readEnvironment({ PORT: '0' }), ServiceError);
  assert.throws(() => readEnvironment({ REQUEST_TIMEOUT_MS: 'x' }), ServiceError);
  assert.throws(() => readEnvironment({ SERVICE_PREFIX: 'backend' }), ServiceError);
});
