import { parseResourceTrustPolicy, readSqlConfig, type Environment } from '../config/environment.js';
import { AuthorizationFacadeClient } from '../identity/authorization-facade-client.js';
import { AuthenticatedReadPolicy } from '../identity/authorization-policy.js';
import { createUnavailableDependencies } from './unavailable-dependencies.js';
import { runtimeMtlsFetch, probeIdentity } from '../identity/mtls-fetch.js';
import { mountedRuleRelease } from './mounted-rule-release.js';
import { createPackageVerifier } from './signed-release.js';
import { createMssqlClient, type SqlClient } from './sql/sql-client.js';
import { createSqlRuleRelease } from './sql/sql-rule-release.js';

export function createDependencies(
  environment: Environment,
  sqlClientFactory: (config: NonNullable<ReturnType<typeof readSqlConfig>>) => SqlClient = createMssqlClient,
) {
  const dependencies = createUnavailableDependencies();
  const release = process.env.RULE_SETS_RELEASE_PATH;
  const sqlConfig = readSqlConfig(process.env);
  if (release && sqlConfig) throw new Error('Configure RULE_SETS_RELEASE_PATH o AP_RULES_SQL_*, no ambos.');
  const trust = process.env.AP_RESOURCE_TRUST_PATH;
  const trustPolicy = environment.resourceTrustPolicy ?? parseResourceTrustPolicy(process.env.AP_RESOURCE_TRUST_POLICY);
  if (environment.authorizationFacadeUrl) {
    const endpoint = new URL(environment.authorizationFacadeUrl);
    const fetcher = runtimeMtlsFetch(Boolean(release || sqlConfig));
    dependencies.identity = new AuthorizationFacadeClient(
      endpoint,
      environment.requestTimeoutMs,
      fetcher,
    );
    dependencies.authorization = new AuthenticatedReadPolicy();
    const audit = { async recordRead(_subject: string, siteId: string, ruleSetId: string) {
      console.info(JSON.stringify({ event: 'ap-rules-read', siteId, ruleSetId }));
    } };
    if (sqlConfig) {
      if (trustPolicy === 'signed' && !trust) {
        throw new Error('Falta AP_RESOURCE_TRUST_PATH para AP_RESOURCE_TRUST_POLICY=signed.');
      }
      const sqlRelease = createSqlRuleRelease(sqlClientFactory(sqlConfig), createPackageVerifier(trustPolicy, trust));
      return {
        ...dependencies,
        repository: sqlRelease.repository,
        artifacts: sqlRelease.artifacts,
        signatures: sqlRelease.signatures,
        release: sqlRelease.release,
        isReady: async () => await probeIdentity(endpoint, fetcher, environment.requestTimeoutMs) &&
          await sqlRelease.isReady().catch(() => false),
        audit,
      };
    }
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
      audit,
    };
  }
  if (release || sqlConfig) throw new Error('La publicación AP requiere la fachada de identidad.');
  return dependencies;
}
