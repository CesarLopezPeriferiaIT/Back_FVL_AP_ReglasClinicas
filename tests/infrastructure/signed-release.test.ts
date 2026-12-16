import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { canonicalJson, createPackageVerifier, sha256, signPackage } from '../../src/infrastructure/signed-release.js';
import { ruleSet } from '../support/fixtures.js';

const pack = () => {
  const base = ruleSet();
  return { ...base, digest: { algorithm: 'sha-256' as const, value: sha256(canonicalJson(base.payload)) } };
};

test('firma Ed25519 jcs-jws que el verificador acepta y que detecta alteraciones', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const dir = mkdtempSync(join(tmpdir(), 'rules-trust-'));
  const trustPath = join(dir, 'trust.json');
  writeFileSync(trustPath, JSON.stringify({ 'k-1': publicKey.export({ type: 'spki', format: 'pem' }) }));
  const verify = createPackageVerifier('signed', trustPath);
  const signed = signPackage(pack(), privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), 'k-1');
  assert.equal(signed.signature?.profile, 'jcs-jws');
  verify(signed);
  assert.throws(() => verify({ ...signed, validUntil: new Date(0).toISOString() }), /firma o la huella/);
  assert.throws(() => verify({ ...signed, payload: { ...signed.payload, version: 'AP-base-9.9.9' } }), /huella de las reglas/);
  const { signature: _s, ...unsigned } = signed;
  assert.throws(() => verify(unsigned), /no incluye firma/);
  const other = signPackage(pack(), generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), 'k-1');
  assert.throws(() => verify(other), /firma o la huella/);
});

test('modo pending verifica solo la huella; modo firmado exige confianza', () => {
  createPackageVerifier('pending')(pack());
  assert.throws(() => createPackageVerifier('signed'), /AP_RESOURCE_TRUST_PATH/);
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  assert.throws(() => signPackage(pack(), rsa, 'k'), /Ed25519/);
});
