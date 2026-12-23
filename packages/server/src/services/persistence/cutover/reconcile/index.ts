/**
 * Phase 5 offline cross-store join: a verified browser snapshot against
 * the SQLite link inventory, the staging campaign handle and the file
 * history report. Read-only; the report is clean only without blockers.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
export { reconcileBrowserLinks } from './reconcileBrowserLinks';
export { verifyBrowserContinuations } from './verifyBrowserContinuations';
export {
  CampaignJoinStatus,
  DesignJoinStatus,
  LinkResolution,
  MatchJoinStatus,
  ReconcileBlockerCode,
} from './reconcileTypes';
export type {
  IBrowserLinkReconciliation,
  IBrowserRecordRef,
} from './reconcileTypes';
