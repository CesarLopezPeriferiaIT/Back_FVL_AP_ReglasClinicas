import assert from 'node:assert/strict';
import test from 'node:test';
import { approveRuleSet } from '../../src/application/approve-rule-set.js';
import { getCurrentRuleSet } from '../../src/application/get-current-rule-set.js';
import { getRuleSetById } from '../../src/application/get-rule-set-by-id.js';
import { publishRuleSet } from '../../src/application/release-rule-set.js';
import { revokeRuleSet } from '../../src/application/revoke-rule-set.js';
import { ServiceError } from '../../src/domain/errors.js';
import { dependencies, ruleSet } from '../support/fixtures.js';

test('current package lookup verifies, audits and returns the reference', async () => {
  let audited = false;
  const deps = dependencies({ audit: { recordRead: async () => { audited = true; } } });
  const value = await getCurrentRuleSet(deps, 'synthetic-site-1', 'token', 'key');
  assert.equal(value.ruleSetId, 'synthetic-set-1');
  assert.equal(audited, true);
});

test('current lookup classifies no reference, expiration and missing artifact', async () => {
  await assert.rejects(getCurrentRuleSet(dependencies({ repository: { findCurrent: async () => null, findPackage: async () => null } }), 's', 't', 'k'), { code: 'not-found' });
  const expired = { ...ruleSet(), validFrom: new Date(0).toISOString(), validUntil: new Date(1).toISOString() };
  await assert.rejects(getCurrentRuleSet(dependencies({ repository: { findCurrent: async () => ({ ruleSetId: expired.ruleSetId, version: expired.version, siteId: expired.siteId, validFrom: expired.validFrom, validUntil: expired.validUntil, evaluatorCompatibility: expired.evaluatorCompatibility }), findPackage: async () => expired } }), expired.siteId, 't', 'k'), { code: 'expired' });
  const base = dependencies();
  await assert.rejects(getCurrentRuleSet({ ...base, artifacts: { readPackage: async () => null } }, 'synthetic-site-1', 't', 'k'), { code: 'unavailable' });
});

test('historical package lookup returns a verified package and rejects missing or expired versions', async () => {
  const deps = dependencies();
  assert.equal((await getRuleSetById(deps, 'synthetic-set-1', 'synthetic-site-1', 't', 'k')).version, '1.0.0');
  await assert.rejects(getRuleSetById(dependencies({ repository: { findCurrent: async () => null, findPackage: async () => null } }), 'missing', 's', 't', 'k'), { code: 'not-found' });
  const old = ruleSet({ validUntil: new Date(0).toISOString() });
  await assert.rejects(getRuleSetById(dependencies({ repository: { findCurrent: async () => null, findPackage: async () => old } }), old.ruleSetId, old.siteId, 't', 'k'), { code: 'expired' });
});

test('approval, publication and revocation enforce required actors and evidence', async () => {
  const deps = dependencies();
  const pkg = ruleSet();
  await approveRuleSet(deps.release, pkg, 'author', { approverId: 'approver', approvedAt: new Date().toISOString(), clinicalDecisionReference: 'DEC-1' });
  await assert.rejects(approveRuleSet(deps.release, pkg, 'author', { approverId: 'author', approvedAt: new Date().toISOString(), clinicalDecisionReference: 'DEC-1' }), ServiceError);
  await assert.rejects(approveRuleSet(deps.release, pkg, '', { approverId: 'approver', approvedAt: new Date().toISOString(), clinicalDecisionReference: 'DEC-1' }), ServiceError);
  await assert.rejects(approveRuleSet(deps.release, pkg, 'author', { approverId: 'approver', approvedAt: new Date().toISOString(), clinicalDecisionReference: '' }), ServiceError);
  await assert.rejects(publishRuleSet(deps.release, pkg, { authorId: 'a', approverId: 'b', publisherId: 'c' }, '', async () => undefined), ServiceError);
  await assert.rejects(publishRuleSet(deps.release, pkg, { authorId: 'a', approverId: 'a', publisherId: 'c' }, 'DEC-1', async () => undefined), ServiceError);
  await assert.rejects(publishRuleSet(deps.release, pkg, { authorId: 'a', approverId: 'b', publisherId: 'c' }, 'DEC-1', async () => { throw new ServiceError('invalid', 'bad signature'); }), ServiceError);
  let published = false;
  await publishRuleSet({ ...deps.release, publishAtomically: async () => { published = true; } }, pkg, { authorId: 'a', approverId: 'b', publisherId: 'c' }, 'DEC-1', async () => undefined);
  assert.equal(published, true);
  await assert.rejects(revokeRuleSet(deps.release, { ruleSetId: pkg.ruleSetId, version: pkg.version, siteId: pkg.siteId, revokedAt: new Date().toISOString(), revokedBy: '', reasonCode: '' }), ServiceError);
  let revoked = false;
  await revokeRuleSet({ ...deps.release, revoke: async () => { revoked = true; } }, { ruleSetId: pkg.ruleSetId, version: pkg.version, siteId: pkg.siteId, revokedAt: new Date().toISOString(), revokedBy: 'operator', reasonCode: 'withdrawn' });
  assert.equal(revoked, true);
});
