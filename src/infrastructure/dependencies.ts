/**
 * Composition of the rules service dependencies for the configured environment.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { parseResourceTrustPolicy, type Environment } from '../config/environment.js';
import { AuthorizationFacadeClient } from '../identity/authorization-facade-client.js';
import { AuthenticatedReadPolicy } from '../identity/authorization-policy.js';
import { createUnavailableDependencies } from './unavailable-dependencies.js';
import { runtimeMtlsFetch, probeIdentity } from '../identity/mtls-fetch.js';
import { mountedRuleRelease } from './mounted-rule-release.js';

export function createDependencies(environment: Environment) {
  const dependencies = createUnavailableDependencies();
  const release = process.env.RULE_SETS_RELEASE_PATH;
  const trust = process.env.AP_RESOURCE_TRUST_PATH;
  const trustPolicy = environment.resourceTrustPolicy ?? parseResourceTrustPolicy(process.env.AP_RESOURCE_TRUST_POLICY);
  if (environment.authorizationFacadeUrl) {
    const endpoint = new URL(environment.authorizationFacadeUrl);
    const fetcher = runtimeMtlsFetch(Boolean(release));
    dependencies.identity = new AuthorizationFacadeClient(
      endpoint,
      environment.requestTimeoutMs,
      fetcher,
    );
    dependencies.authorization = new AuthenticatedReadPolicy();
    if (!release) return dependencies;
    if (trustPolicy === 'signed' && !trust) {
      throw new Error('Falta AP_RESOURCE_TRUST_PATH para AP_RESOURCE_TRUST_POLICY=signed.');
    }
    const mounted = mountedRuleRelease(
      release,
      trustPolicy === 'signed' ? trust : undefined,
      trustPolicy,
    );
    return {
      ...dependencies, ...mounted,
      isReady: () => probeIdentity(endpoint, fetcher, environment.requestTimeoutMs),
      audit: { async recordRead(_subject: string, siteId: string, ruleSetId: string) {
        console.info(JSON.stringify({ event: 'ap-rules-read', siteId, ruleSetId }));
      } },
    };
  }
  if (release) throw new Error('La publicación AP requiere la fachada de identidad.');
  return dependencies;
}
