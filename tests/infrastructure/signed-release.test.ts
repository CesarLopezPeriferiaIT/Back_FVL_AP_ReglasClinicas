import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson, createPackageVerifier, sha256 } from '../../src/infrastructure/signed-release.js';
import { ruleSet } from '../support/fixtures.js';

test('modo pending verifica solo la huella; modo firmado exige confianza', () => {
  const base = ruleSet();
  const pack = { ...base, digest: { algorithm: 'sha-256' as const, value: sha256(canonicalJson(base.payload)) } };
  createPackageVerifier('pending')(pack);
  assert.throws(() => createPackageVerifier('pending')({ ...pack, payload: { ...pack.payload, version: 'AP-base-9.9.9' } }), /huella/);
  assert.throws(() => createPackageVerifier('signed'), /AP_RESOURCE_TRUST_PATH/);
});

test('modo firmado (archivo montado): acepta un JWS EdDSA válido y rechaza alteraciones', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const trustPath = join(mkdtempSync(join(tmpdir(), 'rules-trust-')), 'trust.json');
  writeFileSync(trustPath, JSON.stringify({ 'k-1': publicKey.export({ type: 'spki', format: 'pem' }) }));
  const base = ruleSet();
  const { signature: _s, ...manifest } = { ...base, digest: { algorithm: 'sha-256' as const, value: sha256(canonicalJson(base.payload)) } };
  const input = [JSON.stringify({ alg: 'EdDSA', kid: 'k-1' }), canonicalJson(manifest)].map((part) => Buffer.from(part).toString('base64url')).join('.');
  const signed = { ...manifest, signature: { profile: 'jcs-jws' as const, keyId: 'k-1', compactJws: `${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}` } };
  const verify = createPackageVerifier('signed', trustPath);
  verify(signed);
  assert.throws(() => verify({ ...signed, validUntil: new Date(0).toISOString() }), /firma o la huella/);
  assert.throws(() => verify(manifest), /no incluye firma/);
  assert.throws(() => verify({ ...signed, signature: { ...signed.signature, compactJws: 'a.b' } }), /incompleto/);
});
