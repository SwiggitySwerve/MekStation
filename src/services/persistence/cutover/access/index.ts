/**
 * Read-only proof that shared-campaign access survives a copy or restore.
 * See README.md in this folder.
 *
 * @spec openspec/planning/CAMPAIGN-HOUSE-RULES.md (Phase 5)
 * @spec openspec/specs/campaign-authority/spec.md
 */
export { verifyCopiedAccess } from './verifyCopiedAccess';
export { AccessIssueCode, COPIED_ACCESS_REPORT_FORMAT } from './accessTypes';
export type {
  IAccessIssue,
  ICopiedAccessCounts,
  ICopiedAccessHandles,
  ICopiedAccessReport,
} from './accessTypes';
