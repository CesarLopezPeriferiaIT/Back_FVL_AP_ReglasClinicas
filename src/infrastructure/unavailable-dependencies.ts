/**
 * Fail-closed dependencies for environments without institutional providers.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import type { RuleSetDependencies } from '../application/ports.js';
import { createUnavailableArtifactStore } from './artifacts/unavailable-artifact-store.js';
import { createUnavailableRuleSetRelease } from './release/unavailable-rule-set-release.js';
import { createUnavailableRuleSetRepository } from './repositories/unavailable-rule-set-repository.js';
import { createUnavailableSignatureVerifier } from './signatures/unavailable-signature-verifier.js';
import { ServiceError } from '../domain/errors.js';

const notConfigured = (): never => {
  throw new ServiceError('unavailable', 'Las dependencias institucionales de U-03 no están configuradas.');
};

export function createUnavailableDependencies(): RuleSetDependencies {
  return {
    isReady: async () => false,
    repository: createUnavailableRuleSetRepository(),
    artifacts: createUnavailableArtifactStore(),
    identity: { authenticate: async () => notConfigured() },
    authorization: {
      assertCanRead: () => notConfigured(),
    },
    signatures: createUnavailableSignatureVerifier(),
    audit: { recordRead: async () => notConfigured() },
    release: createUnavailableRuleSetRelease(),
  };
}
