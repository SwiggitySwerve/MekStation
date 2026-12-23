/**
 * Report types for the read-only inspection of copied SQLite histories.
 * Content travels only as SHA-256 digests and stored digests. No event
 * body, opening, seed, command, save, credential, owner id or fingerprint
 * is ever copied into a report.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/event-store/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type Database from 'better-sqlite3';

import type {
  ISqliteLinkTableDigest,
  ISqliteRecordRef,
  SqliteLinkStore,
} from '../links/sqliteLinkTypes';

export const SQLITE_HISTORY_REPORT_FORMAT = 'mekstation.sqlite-histories.v1';

/**
 * Explicit handles on isolated copies with current migrations, as for
 * `inventorySqliteLinks`. Read-only handles work. Either may be absent.
 */
export interface ISqliteHistoryHandles {
  readonly campaign?: Database.Database;
  readonly matches?: Database.Database;
}

export enum SqliteHistoryKind {
  /** One stream of the campaign database's event journal. */
  JournalStream = 'journal-stream',
  /** One `mp_matches` row and its live `mp_match_events`. */
  HostedMatch = 'hosted-match',
  /** One `solo_battles` save. */
  SoloBattle = 'solo-battle',
}

export enum SqliteHistoryState {
  /** A journal stream has no terminal state of its own. */
  Open = 'open',
  Lobby = 'lobby',
  Suspended = 'suspended',
  Completed = 'completed',
  /** The history could not be read far enough to tell. */
  Unknown = 'unknown',
}

export enum SqliteHistoryProvenance {
  /** The opening records the rules a continuation must use. */
  Recorded = 'recorded',
  /** Reviewable only: the rules were never recorded. */
  Missing = 'missing',
  /** Journal streams and unreadable records. */
  NotApplicable = 'not-applicable',
}

export enum SqliteHistorySeverity {
  /** Fails closed: activation must stop. */
  Blocking = 'blocking',
  /** Kept and listed for a reviewer. Does not block. */
  Review = 'review',
}

export enum SqliteHistoryIssueCode {
  JournalUnverified = 'journal-unverified',
  BranchIntegrity = 'branch-integrity',
  EffectiveHeadInvalid = 'effective-head-invalid',
  RecordUnreadable = 'record-unreadable',
  RecordDigestMismatch = 'record-digest-mismatch',
  SequenceInvalid = 'sequence-invalid',
  ReplayRefused = 'replay-refused',
  CommandRecordInvalid = 'command-record-invalid',
  OutcomeUnderivable = 'outcome-underivable',
  SettlementMismatch = 'settlement-mismatch',
  DeploymentMismatch = 'deployment-mismatch',
  LinkageMismatch = 'linkage-mismatch',
  StatusDisagreesWithEvents = 'status-disagrees-with-events',
  ProvenanceMissing = 'provenance-missing',
  RewoundBranchUnverified = 'rewound-branch-unverified',
  /** `readSoloOperation` refuses a campaign's open operation review. */
  OperationUnreadable = 'operation-unreadable',
  /** The open review disagrees with its launch, encounter or mission. */
  OperationMismatch = 'operation-mismatch',
  /** An unsettled workspace battle has no open review to settle against. */
  OperationMissing = 'operation-missing',
  /** Settlement cannot read the career of a pilot an unsettled battle names. */
  PilotCareerUnreadable = 'pilot-career-unreadable',
  /** A pilot's career already credits an unsettled battle. */
  PilotCareerCredited = 'pilot-career-credited',
}

/** `detail` names ids, fields and owner verdicts only, never content. */
export interface ISqliteHistoryIssue {
  readonly historyId: string;
  readonly code: SqliteHistoryIssueCode;
  readonly severity: SqliteHistorySeverity;
  readonly refs: readonly ISqliteRecordRef[];
  readonly detail: string;
}

export interface ISqliteHistoryBranch {
  readonly branchId: string;
  readonly parentBranchId: string | null;
  readonly status: string;
  readonly baseRevision: number;
  /** The revision the branch holds through, from its head row or base. */
  readonly revision: number;
  /** Digest of the event at `revision`, or the base digest when empty. */
  readonly headDigest: string;
  /** True only when the owner resolver materialized and verified it. */
  readonly verified: boolean;
}

export interface ISqliteHistorySupersession {
  readonly supersededBranchId: string;
  readonly replacementBranchId: string;
  readonly priorGeneration: number;
  readonly replacementGeneration: number;
}

export interface ISqliteHistory {
  /** `<kind>:<streamType>/<streamId>`, unique and stable across copies. */
  readonly id: string;
  readonly kind: SqliteHistoryKind;
  readonly store: SqliteLinkStore;
  readonly streamType: string;
  readonly streamId: string;
  readonly campaignId: string | null;
  readonly encounterId: string | null;
  /** The rows this history is stored in, except individual events. */
  readonly refs: readonly ISqliteRecordRef[];
  readonly state: SqliteHistoryState;
  readonly eventCount: number;
  /** sha256 of the canonical JSON of the live events, if readable. */
  readonly eventsSha256: string | null;
  /** The owner's chain or record digest at the head, if verified. */
  readonly headDigest: string | null;
  readonly effectiveBranchId: string | null;
  readonly effectiveGeneration: number | null;
  readonly branches: readonly ISqliteHistoryBranch[];
  readonly supersessions: readonly ISqliteHistorySupersession[];
  /** Hosted rewinds: superseded event rows kept beside the live log. */
  readonly supersededEventCount: number;
  /** Integrity, identity and sequence verified by the owning reader. */
  readonly reviewable: boolean;
  /** Reviewable, unfinished, provenance recorded and continuation proved. */
  readonly resumable: boolean;
  readonly provenance: SqliteHistoryProvenance;
}

export interface ISqliteJournalVerdict {
  /** `openVerifiedSQLiteEventJournal` accepted the whole journal. */
  readonly verified: boolean;
  readonly eventCount: number;
  readonly streamCount: number;
}

export interface ISqliteHistoryReport {
  readonly format: typeof SQLITE_HISTORY_REPORT_FORMAT;
  readonly stores: readonly SqliteLinkStore[];
  /** Tables read in full, comparable with the copy inventory. */
  readonly tables: readonly ISqliteLinkTableDigest[];
  readonly journal: ISqliteJournalVerdict | null;
  readonly histories: readonly ISqliteHistory[];
  readonly issues: readonly ISqliteHistoryIssue[];
  /** Histories with at least one blocking issue, sorted by id. */
  readonly blocked: readonly {
    readonly historyId: string;
    readonly codes: readonly SqliteHistoryIssueCode[];
  }[];
  readonly counts: {
    readonly histories: Readonly<Record<SqliteHistoryKind, number>>;
    readonly reviewable: number;
    readonly resumable: number;
    readonly issues: Readonly<Record<SqliteHistorySeverity, number>>;
  };
  /** No blocking issue. Review issues may remain. */
  readonly clean: boolean;
  /** sha256 of the canonical JSON of every field above. */
  readonly reportHash: string;
}
