/**
 * Ports between the rule set use cases and their repository, artifact and identity adapters.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import type { RuleSetPackage, RuleSetReference } from '../domain/rule-set.js';
import type { ServiceError } from '../domain/errors.js';
import type { ApprovalRecord } from '../domain/approval.js';
import type { PublicationRecord } from '../domain/publication.js';
import type { RevocationRecord } from '../domain/revocation.js';

export interface AuthenticatedIdentity {
  subject: string;
  installationId: string;
  requestId: string;
}

export interface RuleSetRepository {
  findCurrent(siteId: string): Promise<RuleSetReference | null>;
  findPackage(ruleSetId: string, siteId: string): Promise<RuleSetPackage | null>;
}

export interface ArtifactStore {
  readPackage(ruleSetId: string, version: string, siteId: string): Promise<RuleSetPackage | null>;
}

export interface IdentityPort {
  authenticate(
    bearerToken: string | undefined,
    apiKey: string | undefined,
    siteId: string,
    ruleSetId?: string,
  ): Promise<AuthenticatedIdentity>;
}

export interface AuthorizationPolicy {
  assertCanRead(identity: AuthenticatedIdentity, siteId: string, ruleSetId?: string): void;
}

export interface PackageSignatureVerifier {
  verify(ruleSet: RuleSetPackage): Promise<void>;
}

export interface ReleaseAuditPort {
  recordRead(subject: string, siteId: string, ruleSetId: string): Promise<void>;
}

export interface RuleSetReleasePort {
  saveDraft(ruleSet: RuleSetPackage, authorId: string): Promise<void>;
  recordApproval(ruleSetId: string, version: string, approval: ApprovalRecord): Promise<void>;
  publishAtomically(ruleSet: RuleSetPackage, publication: PublicationRecord): Promise<void>;
  revoke(revocation: RevocationRecord): Promise<void>;
}

export interface RuleSetDependencies {
  isReady(): Promise<boolean>;
  repository: RuleSetRepository;
  artifacts: ArtifactStore;
  identity: IdentityPort;
  authorization: AuthorizationPolicy;
  signatures: PackageSignatureVerifier;
  audit: ReleaseAuditPort;
  release: RuleSetReleasePort;
}

export type DependencyFailure = ServiceError;
