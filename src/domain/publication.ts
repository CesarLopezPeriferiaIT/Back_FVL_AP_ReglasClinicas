export type PublicationStatus = 'draft' | 'approved' | 'published' | 'revoked';

export interface PublicationRecord {
  ruleSetId: string;
  version: string;
  siteId: string;
  status: PublicationStatus;
  artifactDigest: string;
  approvedBy: string;
  publishedBy: string;
  publishedAt: string;
}
