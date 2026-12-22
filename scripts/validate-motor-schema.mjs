import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse } from 'yaml';

const root = resolve(import.meta.dirname, '..');
const schema = JSON.parse(await readFile(resolve(root, 'src/validation/rule-set.schema.json'), 'utf8'));
const motorPath = resolve(root, '..', 'motor_reglas_ap/reglas/reglas_ap.json');
const payload = JSON.parse(await readFile(motorPath, 'utf8'));
const engineVersion = /^AP-base-(\d+\.\d+\.\d+)$/.exec(payload.version)?.[1];
assert.ok(engineVersion, `Versión de motor no compatible con AP-base semver: ${payload.version}`);
const now = new Date();
const packageCandidate = {
  schemaVersion: '1.0',
  resourceType: 'clinical-rule-set',
  ruleSetId: 'schema-compatibility-check',
  version: '0.0.0-validation-only',
  siteId: 'schema-validation',
  publishedAt: now.toISOString(),
  validFrom: now.toISOString(),
  validUntil: new Date(now.getTime() + 60_000).toISOString(),
  minimumAppVersion: '0.0.0',
  evaluatorCompatibility: { engineId: 'motor_reglas_ap', minimumVersion: engineVersion, maximumVersion: engineVersion },
  digest: { algorithm: 'sha-256', value: '0'.repeat(64) },
  signature: { profile: 'jcs-jws', keyId: 'validation-only', compactJws: 'a.b.c' },
  payload,
};
const validator = new Ajv2020({ strict: true, allErrors: true, validateFormats: false }).compile(schema);
assert.equal(validator(packageCandidate), true, `El paquete del motor no cumple el esquema; errores=${validator.errors?.length ?? 0}`);
console.log('El schema del paquete acepta estructuralmente motor_reglas_ap/reglas/reglas_ap.json. Esta validación no aprueba clínicamente sus reglas ni firma un paquete.');
