/**
 * Report types for the read-only semantic reconciliation of prepared file
 * copies. Every field is an identifier, count, digest, version or code, so
 * reports can be aggregated without carrying record bodies or credentials.
 * See RULES.md §History analysis.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/vault-sync/spec.md
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */

import type {
  GameSide,
  IGameEndedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import type {
  FileRecordKind,
  IFileCutoverFailure,
  IFileReconciliation,
} from './fileCutoverTypes';

/** Per-record verdict. Only `verified` and `empty` leave a report clean. */
export enum FileHistoryStatus {
  Verified = 'verified',
  /** A zero-event log or snapshot: preserved, nothing to replay. */
  Empty = 'empty',
  /** The replay admission pipeline refused at least one event. */
  Blocked = 'blocked',
  /** Events name a match other than the file's stream. */
  WrongMatch = 'wrong-match',
  /** Index partition, index seed or snapshot file name disagrees with the history. */
  CrossLink = 'cross-link',
  /** A canonical log is not contiguous from its opening. */
  Gap = 'gap',
  /** A producer-3 opening lacks complete recorded rules or seed. */
  IncompleteOpening = 'incomplete-opening',
  /** Producer or export version this build cannot resolve. */
  UnresolvedVersion = 'unresolved-version',
  /** One identity, opening or ending claimed more than once. */
  Ambiguous = 'ambiguous',
  /** Export metadata the vault owner rejects for reasons other than version. */
  InvalidExport = 'invalid-export',
}

export interface IFileHistoryIssue {
  readonly status: FileHistoryStatus;
  /** Stable machine code, e.g. `match-id`, `sequence-gap`, `reload-required`. */
  readonly code: string;
  /** 1-based NDJSON line (or snapshot event index + 1). */
  readonly line: number | null;
  readonly sequence: number | null;
  readonly eventType: string | null;
  /** SHA-256 of the refused line bytes, from the admission pipeline. */
  readonly evidenceDigest: string | null;
}

/** Identity of an accepted history, from the shared replay surface report. */
export interface IReplayStreamIdentity {
  /** `<replaySource>/<id>` for indexed logs, else the path without extension. */
  readonly streamId: string;
  readonly matchId: string;
  readonly firstSequence: number | null;
  readonly lastSequence: number | null;
  readonly eventCount: number;
  /** Fingerprints of the original opening and history before any reader upgrade. */
  readonly openingDigest: string;
  readonly eventsSha256: string;
  readonly stateDigest: string;
  readonly schemaPipelineFingerprint: string;
  readonly producerVersion: number;
  /** The producer-3 opening's recorded seed; null for earlier producers. */
  readonly recordedSeed: number | null;
}

export type HistoryOutcome =
  | {
      readonly state: 'finished';
      readonly winner: GameSide | 'draw';
      readonly reason: IGameEndedPayload['reason'];
      readonly turns: number;
    }
  | {
      readonly state: 'suspended';
      readonly lastSequence: number;
      readonly turns: number;
    };

interface IHistoryRecordBase {
  readonly path: string;
  readonly size: number;
  /** SHA-256 of the original copied bytes, which are never rewritten. */
  readonly sha256: string;
  readonly status: FileHistoryStatus;
  readonly issues: readonly IFileHistoryIssue[];
}

export interface IReplayLogHistory extends IHistoryRecordBase {
  readonly kind: FileRecordKind.ReplayLog;
  readonly indexedBy: {
    readonly indexPath: string;
    readonly replaySource: string;
  } | null;
  readonly stream: IReplayStreamIdentity | null;
  readonly outcome: HistoryOutcome | null;
}

export interface ISnapshotHistory extends IHistoryRecordBase {
  readonly kind: FileRecordKind.SimulationSnapshot;
  readonly seed: number;
  readonly violationCount: number;
  readonly stream: IReplayStreamIdentity | null;
  readonly outcome: HistoryOutcome | null;
}

export interface IReplayIndexHistory extends IHistoryRecordBase {
  readonly kind: FileRecordKind.ReplayIndex;
  readonly entryCount: number;
}

export interface IVaultExportHistory extends IHistoryRecordBase {
  readonly kind: FileRecordKind.VaultBundle;
  readonly bundleVersion: string;
  readonly appVersion: string | null;
  readonly contentType: string;
  readonly itemCount: number;
  readonly versionCompatible: boolean;
}

export type FileHistoryRecord =
  | IReplayLogHistory
  | ISnapshotHistory
  | IReplayIndexHistory
  | IVaultExportHistory;

export type FileHistoryInput =
  | { readonly status: 'matched' }
  | ({ readonly status: 'changed' } & IFileReconciliation)
  | {
      readonly status: 'unreadable';
      readonly failures: readonly IFileCutoverFailure[];
    };

export interface IFileHistoryReport {
  readonly format: 'mekstation-file-history-analysis';
  readonly formatVersion: 1;
  /** Whether the copy still equals the inventory it was prepared from. */
  readonly input: FileHistoryInput;
  /** Sorted by path. Empty unless the input matched. */
  readonly records: readonly FileHistoryRecord[];
  readonly counts: Readonly<Record<FileHistoryStatus, number>>;
  /** True only when the input matched and every record is verified or empty. */
  readonly clean: boolean;
  /** Highest producer-rules version this build's readers resolve. */
  readonly readerMaxProducerVersion: number;
  /** What a verified record does and does not prove. */
  readonly limits: readonly string[];
}
