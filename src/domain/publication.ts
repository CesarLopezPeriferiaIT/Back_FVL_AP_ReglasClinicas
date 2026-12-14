/**
 * Publication status and record of a rule set.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */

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
