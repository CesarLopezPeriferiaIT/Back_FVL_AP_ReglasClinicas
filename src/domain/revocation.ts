export interface RevocationRecord {
  ruleSetId: string;
  version: string;
  siteId: string;
  revokedAt: string;
  revokedBy: string;
  reasonCode: string;
}
