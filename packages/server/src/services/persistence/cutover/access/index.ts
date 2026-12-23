/**
 * Read-only proof that shared-campaign access survives a copy or restore.
 * See README.md in this folder.
 *
 * @see docs/CAMPAIGN-HOUSE-RULES.md (Phase 5)
 */
export { verifyCopiedAccess } from './verifyCopiedAccess';
export { AccessIssueCode, COPIED_ACCESS_REPORT_FORMAT } from './accessTypes';
export type {
  IAccessIssue,
  ICopiedAccessCounts,
  ICopiedAccessHandles,
  ICopiedAccessReport,
} from './accessTypes';
