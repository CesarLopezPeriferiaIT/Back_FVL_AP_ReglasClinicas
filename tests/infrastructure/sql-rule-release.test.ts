import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { RuleSetPackage } from '../../src/domain/rule-set.js';
import { canonicalJson, sha256 } from '../../src/infrastructure/signed-release.js';
import { createSqlRuleAdmin, createSqlRuleRelease, isUuid, RULE_CODES } from '../../src/infrastructure/sql/sql-rule-release.js';
import { createFakeSql } from '../support/fake-sql.js';
import { ruleSet } from '../support/fixtures.js';

const author = randomUUID();
const approver = randomUUID();
const publisher = randomUUID();

function draft(overrides: Partial<RuleSetPackage> = {}): RuleSetPackage {
  const base = ruleSet({ ruleSetId: randomUUID(), siteId: '*', ...overrides });
  const { signature: _signature, ...unsigned } = base;
  return { ...unsigned, digest: { algorithm: 'sha-256', value: sha256(canonicalJson(base.payload)) } };
}

const approval = (approvedAt = new Date(Date.now() - 120_000).toISOString()) =>
  ({ approverId: approver, approvedAt, clinicalDecisionReference: 'ACTA-2026-12' });

const publication = (pack: RuleSetPackage, overrides = {}) => ({
  ruleSetId: pack.ruleSetId, version: pack.version, siteId: pack.siteId, status: 'published' as const,
  artifactDigest: pack.digest.value, approvedBy: approver, publishedBy: publisher, publishedAt: pack.publishedAt, ...overrides,
});

function setup() {
  const sql = createFakeSql();
  const verified: string[] = [];
  const adapter = createSqlRuleRelease(sql, (pack) => { verified.push(pack.ruleSetId); });
  return { sql, adapter, admin: createSqlRuleAdmin(sql), verified };
}

test('ciclo completo: borrador, aprobación, publicación, lectura y revocación', async () => {
  const { sql, adapter, admin, verified } = setup();
  const pack = draft();
  await adapter.release.saveDraft(pack, author, 'Acta FVL');
  assert.equal((await admin.list())[0]?.status, 'draft');
  assert.equal(await adapter.repository.findCurrent('sede-1'), null);
  assert.equal(await adapter.repository.findPackage(pack.ruleSetId, 'sede-1'), null);

  await adapter.release.recordApproval(pack.ruleSetId, pack.version, approval());
  assert.equal((await admin.list())[0]?.status, 'approved');
  await adapter.release.publishAtomically(pack, publication(pack));
  assert.deepEqual(verified, [pack.ruleSetId]);

  const row = sql.versions.get(pack.ruleSetId)!;
  assert.equal(row.aprobador_id, approver);
  assert.equal(row.huella?.toString('hex'), pack.digest.value);
  assert.equal(row.fuente, 'Acta FVL');
  assert.deepEqual(sql.audits.map((a) => a.accion), ['REGLAS_BORRADOR', 'REGLAS_APROBACION', 'REGLAS_PUBLICACION']);

  const current = await adapter.repository.findCurrent('cualquier-sede');
  assert.equal(current?.ruleSetId, pack.ruleSetId);
  assert.equal(current?.siteId, '*');
  assert.equal((await adapter.artifacts.readPackage(pack.ruleSetId, pack.version, 'otra'))?.ruleSetId, pack.ruleSetId);
  assert.equal(await adapter.artifacts.readPackage(pack.ruleSetId, '9.9.9', 'otra'), null);
  await adapter.signatures.verify(pack);
  const listed = await admin.list();
  assert.equal(listed[0]?.status, 'published');
  assert.equal(listed[0]?.validFrom, pack.validFrom);

  await adapter.release.revoke({ ruleSetId: pack.ruleSetId, version: pack.version, siteId: '*', revokedAt: new Date().toISOString(), revokedBy: publisher, reasonCode: 'ERROR_UMBRAL' });
  assert.equal(await adapter.repository.findCurrent('sede-1'), null);
  assert.equal(await adapter.repository.findPackage(pack.ruleSetId, 'sede-1'), null);
  assert.equal((await admin.list())[0]?.status, 'revoked');
  assert.equal((await admin.loadState(pack.ruleSetId)).revoked, true);
  assert.equal(await adapter.isReady(), true);
});

test('la versión vigente es la más reciente ya iniciada; una programada todavía no rige', async () => {
  const { adapter } = setup();
  const older = draft({ payload: { ...ruleSet().payload, version: 'AP-base-1.0.0' } });
  const newer = draft({ payload: { ...ruleSet().payload, version: 'AP-base-1.0.1' } });
  const scheduled = draft({ payload: { ...ruleSet().payload, version: 'AP-base-1.0.2' }, validFrom: new Date(Date.now() + 3_600_000).toISOString(), validUntil: new Date(Date.now() + 7_200_000).toISOString() });
  for (const [pack, offset] of [[older, 20_000], [newer, 10_000]] as const) {
    const at = new Date(Date.now() - offset).toISOString();
    const dated = { ...pack, validFrom: at };
    await adapter.release.saveDraft(dated, author);
    await adapter.release.recordApproval(dated.ruleSetId, dated.version, approval(new Date(Date.now() - 120_000).toISOString()));
    await adapter.release.publishAtomically(dated, publication(dated));
  }
  await adapter.release.saveDraft(scheduled, author);
  await adapter.release.recordApproval(scheduled.ruleSetId, scheduled.version, approval());
  await adapter.release.publishAtomically(scheduled, publication(scheduled));
  assert.equal((await adapter.repository.findCurrent('s'))?.ruleSetId, newer.ruleSetId);
});

test('borrador: rechaza ids no uuid y versiones repetidas', async () => {
  const { adapter } = setup();
  await assert.rejects(adapter.release.saveDraft(draft({ ruleSetId: 'no-uuid' }), author), { code: 'invalid' });
  await assert.rejects(adapter.release.saveDraft(draft(), 'autor'), { code: 'invalid' });
  await adapter.release.saveDraft(draft(), author);
  await assert.rejects(adapter.release.saveDraft(draft(), author), { code: 'invalid', message: /Ya existe la versión AP-base-1.0.0/ });
});

test('aprobación: exige borrador existente, no publicado, sin aprobación previa y con aprobador distinto del autor', async () => {
  const { adapter } = setup();
  const pack = draft();
  await assert.rejects(adapter.release.recordApproval(pack.ruleSetId, pack.version, { ...approval(), approverId: 'x' }), { code: 'invalid' });
  await assert.rejects(adapter.release.recordApproval(pack.ruleSetId, pack.version, approval()), { code: 'not-found' });
  await assert.rejects(adapter.release.recordApproval('no-uuid', pack.version, approval()), { code: 'not-found' });
  await adapter.release.saveDraft(pack, author);
  await assert.rejects(adapter.release.recordApproval(pack.ruleSetId, pack.version, { ...approval(), approverId: author.toUpperCase() }), { code: 'forbidden' });
  await adapter.release.recordApproval(pack.ruleSetId, pack.version, approval());
  await assert.rejects(adapter.release.recordApproval(pack.ruleSetId, pack.version, approval()), { message: /ya tiene aprobación/ });
  await adapter.release.publishAtomically(pack, publication(pack));
  await assert.rejects(adapter.release.recordApproval(pack.ruleSetId, pack.version, approval()), { message: /ya está publicada/ });
});

test('publicación: exige aprobación, identidades registradas y distintas, mismo contenido y vigencia posterior', async () => {
  const { sql, adapter } = setup();
  const pack = draft();
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack, { publishedBy: 'x' })), { code: 'invalid' });
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack)), { code: 'not-found' });
  await adapter.release.saveDraft(pack, author);
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack)), { code: 'forbidden', message: /aprobación clínica previa/ });
  await adapter.release.recordApproval(pack.ruleSetId, pack.version, approval());
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack, { approvedBy: randomUUID() })), { code: 'forbidden' });
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack, { publishedBy: author })), { code: 'forbidden' });
  const altered = { ...pack, digest: { algorithm: 'sha-256' as const, value: 'b'.repeat(64) } };
  await assert.rejects(adapter.release.publishAtomically(altered, publication(altered)), { message: /difiere del borrador aprobado/ });
  const early = { ...pack, validFrom: new Date(Date.now() - 3_600_000).toISOString() };

  await assert.rejects(adapter.release.publishAtomically(early, publication(early)), { message: /antes de la aprobación/ });
  assert.equal(sql.versions.get(pack.ruleSetId)?.vigente_desde, null);
  await adapter.release.publishAtomically(pack, publication(pack));
  await assert.rejects(adapter.release.publishAtomically(pack, publication(pack)), { message: /ya está publicada/ });
});

test('publicación: una misma vigencia para dos versiones se rechaza y no deja cambios', async () => {
  const { sql, adapter } = setup();
  const at = new Date().toISOString();
  const first = draft({ validFrom: at });
  const second = draft({ validFrom: at, payload: { ...ruleSet().payload, version: 'AP-base-1.0.1' } });
  for (const pack of [first, second]) {
    await adapter.release.saveDraft(pack, author);
    await adapter.release.recordApproval(pack.ruleSetId, pack.version, approval());
  }
  await adapter.release.publishAtomically(first, publication(first));
  await assert.rejects(adapter.release.publishAtomically(second, publication(second)), { message: /misma vigencia/ });
  assert.equal(sql.values.has(`${second.ruleSetId}|${RULE_CODES.publication}`), false);
});

test('revocación: solo versiones publicadas y una sola vez', async () => {
  const { adapter } = setup();
  const pack = draft();
  const revocation = { ruleSetId: pack.ruleSetId, version: pack.version, siteId: '*', revokedAt: new Date().toISOString(), revokedBy: publisher, reasonCode: 'R' };
  await assert.rejects(adapter.release.revoke({ ...revocation, revokedBy: 'x' }), { code: 'invalid' });
  await assert.rejects(adapter.release.revoke(revocation), { code: 'not-found' });
  await adapter.release.saveDraft(pack, author);
  await assert.rejects(adapter.release.revoke(revocation), { code: 'not-found' });
  await adapter.release.recordApproval(pack.ruleSetId, pack.version, approval());
  await adapter.release.publishAtomically(pack, publication(pack));
  await adapter.release.revoke(revocation);
  await assert.rejects(adapter.release.revoke(revocation), { message: /ya está revocada/ });
});

test('lectura: respeta la sede de paquetes no globales y detecta paquetes dañados', async () => {
  const { sql, adapter, admin } = setup();
  const local = draft({ siteId: 'sede-1' });
  await adapter.release.saveDraft(local, author);
  await adapter.release.recordApproval(local.ruleSetId, local.version, approval());
  await adapter.release.publishAtomically(local, publication(local));
  assert.equal(await adapter.repository.findCurrent('sede-2'), null);
  assert.equal(await adapter.repository.findPackage(local.ruleSetId, 'sede-2'), null);
  assert.equal((await adapter.repository.findCurrent('sede-1'))?.ruleSetId, local.ruleSetId);

  sql.values.get(`${local.ruleSetId}|${RULE_CODES.package}`)!.texto = '{roto';
  await assert.rejects(adapter.repository.findCurrent('sede-1'), { code: 'unavailable', message: /no es JSON válido/ });
  sql.values.get(`${local.ruleSetId}|${RULE_CODES.package}`)!.texto = JSON.stringify({ ...local, ruleSetId: randomUUID() });
  await assert.rejects(adapter.repository.findPackage(local.ruleSetId, 'sede-1'), { message: /no corresponde a su versión/ });
  sql.values.delete(`${local.ruleSetId}|${RULE_CODES.package}`);
  await assert.rejects(admin.loadState(local.ruleSetId), { message: /no tiene paquete/ });
});

test('auditoría opcional y consultas de administración', async () => {
  const { sql, adapter, admin } = setup();
  sql.auditTable = false;
  await adapter.release.saveDraft(draft(), author);
  assert.equal(sql.audits.length, 0);
  sql.users.set('aprobador@fvl.org', { uuid: approver, estado: 'A' });
  sql.users.set('inactivo@fvl.org', { uuid: randomUUID(), estado: 'I' });
  assert.equal(await admin.findActiveUserId(' Aprobador@FVL.org '), approver);
  await assert.rejects(admin.findActiveUserId('inactivo@fvl.org'), { code: 'not-found' });
  await assert.rejects(admin.loadState(randomUUID()), { code: 'not-found' });
  assert.equal(isUuid(randomUUID()), true);
  assert.equal(isUuid('x'), false);
});
