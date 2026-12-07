import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { createApp } from '../../src/app.js';
import { readEnvironment } from '../../src/config/environment.js';
import { createUnavailableDependencies } from '../../src/infrastructure/unavailable-dependencies.js';
import { dependencies } from '../support/fixtures.js';

async function withServer(run: (baseUrl: string) => Promise<void>, deps = dependencies()): Promise<void> {
  const server = createServer(createApp(readEnvironment({ PORT: '3000' }), deps));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server failed to bind.');
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('health and readiness reflect liveness and dependencies', async () => {
  await withServer(async (base) => {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.ok(health.headers.get('x-request-id'));
    assert.equal((await (await fetch(`${base}/readyz`)).json() as { status: string }).status, 'ready');
  });
  await withServer(async (base) => assert.equal((await fetch(`${base}/readyz`)).status, 503), createUnavailableDependencies());
});

test('current and historical endpoints return AP envelopes and no-store', async () => {
  await withServer(async (base) => {
    const headers = { Authorization: 'Bearer test-token', 'X-API-Key': 'test-key' };
    const current = await fetch(`${base}/ap/rule-sets/current?siteId=synthetic-site-1`, { headers });
    assert.equal(current.status, 200);
    assert.equal(current.headers.get('cache-control'), 'no-store');
    assert.equal((await current.json() as { error: boolean; code: string }).code, 'OK');
    const historical = await fetch(`${base}/ap/rule-sets/synthetic-set-1?siteId=synthetic-site-1`, { headers });
    assert.equal(historical.status, 200);
  });
});

test('invalid query gets a 400 envelope and missing institutional auth fails closed', async () => {
  await withServer(async (base) => {
    const invalid = await fetch(`${base}/ap/rule-sets/current`);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json() as { error: boolean }).error, true);
  });
  await withServer(async (base) => {
    const unavailable = await fetch(`${base}/ap/rule-sets/current?siteId=s1`, { headers: { Authorization: 'Bearer t', 'X-API-Key': 'k' } });
    assert.equal(unavailable.status, 503);
  }, createUnavailableDependencies());
});
