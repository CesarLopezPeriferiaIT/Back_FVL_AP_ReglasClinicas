import assert from 'node:assert/strict';
import test from 'node:test';
import { createUnavailableArtifactStore } from '../../src/infrastructure/artifacts/unavailable-artifact-store.js';
import { createUnavailableRuleSetRelease } from '../../src/infrastructure/release/unavailable-rule-set-release.js';
import { createUnavailableRuleSetRepository } from '../../src/infrastructure/repositories/unavailable-rule-set-repository.js';
import { createUnavailableSignatureVerifier } from '../../src/infrastructure/signatures/unavailable-signature-verifier.js';
import { ruleSet } from '../support/fixtures.js';

test('institutional adapters fail closed until providers are configured', async () => {
  const pkg = ruleSet();
  const repository = createUnavailableRuleSetRepository();
  await assert.rejects(repository.findCurrent(pkg.siteId), { code: 'unavailable' });
  await assert.rejects(repository.findPackage(pkg.ruleSetId, pkg.siteId), { code: 'unavailable' });
  await assert.rejects(createUnavailableArtifactStore().readPackage(pkg.ruleSetId, pkg.version, pkg.siteId), { code: 'unavailable' });
  await assert.rejects(createUnavailableSignatureVerifier().verify(pkg), { code: 'unavailable' });
  const release = createUnavailableRuleSetRelease();
  await assert.rejects(release.saveDraft(pkg, 'author'), { code: 'unavailable' });
  await assert.rejects(release.recordApproval(pkg.ruleSetId, pkg.version, { approverId: 'approver', approvedAt: new Date().toISOString(), clinicalDecisionReference: 'D1' }), { code: 'unavailable' });
  await assert.rejects(release.publishAtomically(pkg, { ruleSetId: pkg.ruleSetId, version: pkg.version, siteId: pkg.siteId, status: 'published', artifactDigest: pkg.digest.value, approvedBy: 'approver', publishedBy: 'publisher', publishedAt: pkg.publishedAt }), { code: 'unavailable' });
  await assert.rejects(release.revoke({ ruleSetId: pkg.ruleSetId, version: pkg.version, siteId: pkg.siteId, revokedAt: new Date().toISOString(), revokedBy: 'operator', reasonCode: 'withdrawn' }), { code: 'unavailable' });
});
