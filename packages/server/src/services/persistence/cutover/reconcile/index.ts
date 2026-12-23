/**
 * Phase 5 offline cross-store join: a verified browser snapshot against
 * the SQLite link inventory, the staging campaign handle and the file
 * history report. Read-only; the report is clean only without blockers.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
export {
  BROWSER_LINK_RECONCILIATION_LIMITS,
  reconcileBrowserLinks,
} from './reconcileBrowserLinks';
export { verifyBrowserContinuations } from './verifyBrowserContinuations';
export {
  BROWSER_CONTINUATION_FORMAT,
  BROWSER_LINK_RECONCILIATION_FORMAT,
  CampaignJoinStatus,
  DesignJoinStatus,
  LinkResolution,
  MatchJoinStatus,
  ReconcileBlockerCode,
} from './reconcileTypes';
export type {
  IBrowserContinuationCheck,
  IBrowserContinuationVerification,
  IBrowserLinkReconciliation,
  IBrowserRecordRef,
  ICampaignJoin,
  IDesignJoin,
  ILinkJoin,
  IMatchJoin,
  IReconcileBlocker,
  IReconcileBrowserLinksInput,
} from './reconcileTypes';
