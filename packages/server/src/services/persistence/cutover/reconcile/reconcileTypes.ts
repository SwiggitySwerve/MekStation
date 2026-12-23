/**
 * Report types for the offline join of a browser snapshot with the SQLite
 * link inventory and, optionally, the file history report (Phase 5).
 *
 * Every field is an id, a field name, a count, a version, a code or a
 * SHA-256 digest. No record body, payload, save, event, token or credential
 * is copied: a browser record is named by its snapshot location, path and
 * proof, a SQLite row by its `ISqliteRecordRef`, a file by its path.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import type { IBrowserStoreSnapshot } from '@/services/persistence/cutover/browser';

import type { IFileHistoryReport } from '../files';
import type { ISqliteLinkInventory, ISqliteRecordRef } from '../links';

export const BROWSER_LINK_RECONCILIATION_FORMAT =
  'mekstation.browser-link-reconciliation.v1';

export interface IReconcileBrowserLinksInput {
  /** A captured snapshot; it is verified again here. */
  readonly snapshot: IBrowserStoreSnapshot;
  /** `inventorySqliteLinks` over the staging copies. */
  readonly sqlite: ISqliteLinkInventory;
  /** Open handle on the staging copy of the campaign store. Read only. */
  readonly campaign: Database.Database;
  /** `analyzeFileHistory` over the staged file copies, when carried. */
  readonly files?: IFileHistoryReport;
}

export enum ReconcileBlockerCode {
  /** The snapshot fails its format or proofs; nothing else is joined. */
  SnapshotRefused = 'snapshot-refused',
  /** The link inventory is malformed or its hash does not match. */
  SqliteInventoryInvalid = 'sqlite-inventory-invalid',
  /** The campaign handle does not hold the rows the inventory read. */
  SqliteHandleMismatch = 'sqlite-handle-mismatch',
  /** The file report is malformed or not clean. */
  FilesReportNotClean = 'files-report-not-clean',
  /** A browser item the inventory did not verify. */
  BrowserItemNotVerified = 'browser-item-not-verified',
  /** A finding the SQLite link inventory already raised. */
  SqliteFinding = 'sqlite-finding',
  /** One design id in both stores with content no stored version has. */
  DesignDivergent = 'design-divergent',
  /** A design body that does not parse into a content hash. */
  DesignUnreadable = 'design-unreadable',
  /** A pinned design version that the design's store does not hold. */
  DesignVersionMissing = 'design-version-missing',
  /** A pinned version of a browser-only design, which keeps no versions. */
  DesignVersionUnverifiable = 'design-version-unverifiable',
  /** A required target is in no store. */
  DanglingReference = 'dangling-reference',
  /** One campaign id in both stores with different bodies. */
  CampaignDivergent = 'campaign-divergent',
  /** A campaign body that cannot be read for comparison. */
  CampaignUnreadable = 'campaign-unreadable',
  /** Browser roster and SQLite roster disagree for one campaign. */
  RosterDivergent = 'roster-divergent',
  /** A match pending in one store and processed in the other. */
  OutcomeConflict = 'outcome-conflict',
  /** A vault pilot id in both stores; their bodies cannot be compared. */
  PilotCollision = 'pilot-collision',
  /** The gated replay reader refuses the browser match log. */
  MatchLogRefused = 'match-log-refused',
  /** The browser log and a carried file history of one match differ. */
  MatchLogDivergent = 'match-log-divergent',
  /** A browser log whose id SQLite also stores, with no comparable digest. */
  MatchLogNotComparable = 'match-log-not-comparable',
  /** More than one carried history claims the match. */
  MatchLogAmbiguous = 'match-log-ambiguous',
}

/** Where a browser record lives in the snapshot. Never its value. */
export interface IBrowserRecordRef {
  readonly location: string;
  /** The localStorage key, or the codec-encoded IndexedDB key. */
  readonly key: string;
  readonly path: string;
  readonly proof: string;
}

export interface IReconcileBlocker {
  readonly code: ReconcileBlockerCode;
  /** The design, campaign, pilot or match id concerned, if any. */
  readonly id: string | null;
  readonly browser: readonly IBrowserRecordRef[];
  readonly sqlite: readonly ISqliteRecordRef[];
  readonly files: readonly string[];
  /** Ids, field names, codes and counts only. */
  readonly detail: string;
}

export enum DesignJoinStatus {
  /** Only the browser holds the id: preserved as a browser-only design. */
  BrowserOnly = 'browser-only',
  /** Same content as the SQLite current row or current version. */
  Same = 'same',
  /** Same content as an older SQLite version only. */
  Superseded = 'superseded',
  Divergent = 'divergent',
  Unreadable = 'unreadable',
}

export interface IDesignJoin {
  readonly designId: string;
  readonly browser: IBrowserRecordRef;
  readonly contentHash: string | null;
  readonly status: DesignJoinStatus;
  readonly sqlite: ISqliteRecordRef | null;
  readonly currentVersion: number | null;
  /** SQLite versions whose canonical content hash equals the browser's. */
  readonly matchedVersions: readonly number[];
  /** SQLite versions whose stored data does not parse. */
  readonly unreadableVersions: readonly number[];
}

export enum CampaignJoinStatus {
  BrowserOnly = 'browser-only',
  Same = 'same',
  Divergent = 'divergent',
  Unreadable = 'unreadable',
}

export interface ICampaignJoin {
  readonly campaignId: string;
  readonly browser: readonly IBrowserRecordRef[];
  readonly status: CampaignJoinStatus;
  readonly sqlite: ISqliteRecordRef | null;
}

export enum MatchJoinStatus {
  /** No other store holds a history for the id: preserved. */
  BrowserOnly = 'browser-only',
  /** Metadata without events: nothing to replay or compare. */
  NoBrowserLog = 'no-browser-log',
  Same = 'same',
  Divergent = 'divergent',
  Refused = 'refused',
  NotComparable = 'not-comparable',
  Ambiguous = 'ambiguous',
}

export interface IMatchJoin {
  readonly matchId: string;
  readonly status: MatchJoinStatus;
  readonly eventCount: number;
  /** Replay surface digest of the admitted browser log. */
  readonly stateDigest: string | null;
  /** Gated analysis of the admitted log: canonical SHA-256 of its opening. */
  readonly openingDigest: string | null;
  /** Gated analysis of the admitted log: canonical SHA-256 of its events. */
  readonly eventsSha256: string | null;
  /** Whether the admitted log ends in GameEnded. */
  readonly state: 'suspended' | 'finished' | null;
  readonly fileStreams: readonly string[];
  readonly sqliteHistory: boolean;
}

/** Where a browser reference resolved. */
export enum LinkResolution {
  Browser = 'browser',
  Sqlite = 'sqlite',
  Files = 'files',
  /** Canonical catalog designs live outside every store joined here. */
  CatalogNotChecked = 'catalog-not-checked',
  /** An optional target missing everywhere; listed, not blocking. */
  Absent = 'absent',
  Dangling = 'dangling',
}

export interface ILinkJoin {
  readonly from: IBrowserRecordRef;
  readonly kind: string;
  readonly targetId: string;
  readonly version: number | null;
  readonly resolvedIn: readonly LinkResolution[];
}

export const BROWSER_CONTINUATION_FORMAT =
  'mekstation.browser-continuation-verification.v1';

/** One browser match id. `reason` is a code and ids, never a value. */
export interface IBrowserContinuationCheck {
  readonly matchId: string;
  readonly verified: boolean;
  readonly reason?: string;
}

export interface IBrowserContinuationVerification {
  /** True only when every check verified (vacuously true with none). */
  readonly clean: boolean;
  /** Sorted by match id. */
  readonly checks: readonly IBrowserContinuationCheck[];
  /** SHA-256 of the canonical evidence behind every check. */
  readonly proofHash: string;
}

export interface IBrowserLinkReconciliation {
  readonly format: typeof BROWSER_LINK_RECONCILIATION_FORMAT;
  /** True only when no blocker was raised. */
  readonly clean: boolean;
  readonly snapshotProof: string | null;
  readonly sqliteInventoryHash: string | null;
  readonly designs: readonly IDesignJoin[];
  readonly campaigns: readonly ICampaignJoin[];
  readonly matches: readonly IMatchJoin[];
  readonly links: readonly ILinkJoin[];
  /** Browser records no other store holds; conversion must carry them. */
  readonly preserved: readonly IBrowserRecordRef[];
  readonly blockers: readonly IReconcileBlocker[];
  readonly counts: {
    readonly blockers: Readonly<Record<ReconcileBlockerCode, number>>;
    readonly designs: Readonly<Record<DesignJoinStatus, number>>;
    readonly campaigns: Readonly<Record<CampaignJoinStatus, number>>;
    readonly matches: Readonly<Record<MatchJoinStatus, number>>;
    readonly links: Readonly<Record<LinkResolution, number>>;
    readonly preserved: number;
  };
  readonly limits: readonly string[];
}
