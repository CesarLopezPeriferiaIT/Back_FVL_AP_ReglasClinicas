/**
 * Rule set package, reference and signature entities.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */

export interface EvaluatorCompatibility {
  engineId: 'motor_reglas_ap';
  minimumVersion: string;
  maximumVersion: string;
}

export interface PackageSignature {
  profile: 'jcs-jws';
  keyId: string;
  compactJws: string;
}

export interface RuleSetPackage {
  schemaVersion: '1.0';
  resourceType: 'clinical-rule-set';
  ruleSetId: string;
  version: string;
  siteId: string;
  publishedAt: string;
  validFrom: string;
  validUntil: string;
  minimumAppVersion: string;
  evaluatorCompatibility: EvaluatorCompatibility;
  digest: { algorithm: 'sha-256'; value: string };
  signature?: PackageSignature;
  payload: Record<string, unknown>;
}

export interface RuleSetReference {
  ruleSetId: string;
  version: string;
  siteId: string;
  validFrom: string;
  validUntil: string;
  evaluatorCompatibility: EvaluatorCompatibility;
}

export interface PublishedRuleSet extends RuleSetPackage {
  status: 'published' | 'revoked';
}
