/**
 * Revocation record of a rule set.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */

export interface RevocationRecord {
  ruleSetId: string;
  version: string;
  siteId: string;
  revokedAt: string;
  revokedBy: string;
  reasonCode: string;
}
