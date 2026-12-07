import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthorizationFacadeClient } from '../../src/identity/authorization-facade-client.js';

test('validates identity without requesting role or site authorization', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const client = new AuthorizationFacadeClient(new URL('https://auth.example/internal/v1'), 2500, (async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return Response.json({ subject: 'user-1', installationId: 'install-1', activeSiteId: 'site-context' });
  }) as typeof fetch);
  const identity = await client.authenticate('jwt', 'api-key', 'site-1', 'rules-1');
  assert.equal(requestUrl, 'https://auth.example/internal/v1/authorization/session-context');
  assert.equal(new Headers(requestInit?.headers).get('authorization'), 'Bearer jwt');
  assert.equal(new Headers(requestInit?.headers).get('x-api-key'), 'api-key');
  assert.equal(requestInit?.body, undefined);
  assert.equal(identity.subject, 'user-1');
  assert.equal(identity.installationId, 'install-1');
  assert.match(identity.requestId, /^[0-9a-f-]{36}$/);
});

test('requires both credentials before making a request', async () => {
  const client = new AuthorizationFacadeClient(new URL('https://auth.example/internal/v1'), 100, (async () => { throw new Error('should not call'); }) as typeof fetch);
  await assert.rejects(client.authenticate(undefined, 'key', 'site'), { code: 'unauthorized' });
});

test('maps unauthorized, forbidden, service, network and malformed responses safely', async () => {
  for (const [status, code] of [[401, 'unauthorized'], [403, 'forbidden'], [503, 'unavailable']] as const) {
    const client = new AuthorizationFacadeClient(new URL('https://auth.example/internal/v1/'), 100, (async () => new Response(null, { status })) as typeof fetch);
    await assert.rejects(client.authenticate('jwt', 'key', 'site'), { code });
  }
  const unavailable = new AuthorizationFacadeClient(new URL('https://auth.example/'), 100, (async () => { throw new Error('network'); }) as typeof fetch);
  await assert.rejects(unavailable.authenticate('jwt', 'key', 'site'), { code: 'unavailable' });
  const malformed = new AuthorizationFacadeClient(new URL('https://auth.example/'), 100, (async () => Response.json({ subject: 'u' })) as typeof fetch);
  await assert.rejects(malformed.authenticate('jwt', 'key', 'site'), { code: 'unavailable' });
});
