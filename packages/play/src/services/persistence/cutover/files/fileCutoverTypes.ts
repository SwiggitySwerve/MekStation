/**
 * Types for the copy-only cutover adapter over replay, simulation and vault
 * export files that live outside SQLite and IndexedDB. See RULES.md.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/vault-sync/spec.md
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */

/** Recognized file shapes. The caller declares one per path. */
export enum FileRecordKind {
  /** NDJSON event log, one `IGameEvent` per line (`<source>/<id>.jsonl`). */
  ReplayLog = 'replay-log',
  /** `replay-index.json`, an array of `IReplayManifestEntry`. */
  ReplayIndex = 'replay-index',
  /** `SnapshotManager` failed-scenario snapshot (`<seed>_<ts>.json`). */
  SimulationSnapshot = 'simulation-snapshot',
  /** Signed vault export (`.mekbundle`, `IShareableBundle`). */
  VaultBundle = 'vault-bundle',
}

export enum FileCutoverFailureCode {
  InvalidPath = 'invalid-path',
  PathEscape = 'path-escape',
  Alias = 'alias',
  Link = 'link',
  Missing = 'missing',
  NotAFile = 'not-a-file',
  UnrecognizedShape = 'unrecognized-shape',
  ManifestLink = 'manifest-link',
  SourceChanged = 'source-changed',
  BackupMismatch = 'backup-mismatch',
  RestoreMismatch = 'restore-mismatch',
  DestinationConflict = 'destination-conflict',
  RootOverlap = 'root-overlap',
  InvalidReceipt = 'invalid-receipt',
}

export interface IFileCutoverFailure {
  readonly code: FileCutoverFailureCode;
  /** Relative path the failure is about, or a root label such as `<backup>`. */
  readonly path: string;
  readonly detail: string;
}

/** One file the caller wants carried. Paths are POSIX, relative to a root. */
export interface IFileRecordRequest {
  readonly path: string;
  readonly kind: FileRecordKind;
}

export interface IReplayLogSummary {
  readonly kind: FileRecordKind.ReplayLog;
  readonly eventCount: number;
  /** Distinct `IGameEvent.gameId` values in file order. */
  readonly gameIds: readonly string[];
}

export interface IReplayIndexSummary {
  readonly kind: FileRecordKind.ReplayIndex;
  readonly entryCount: number;
  /** Inventory paths each entry links to, in index order. */
  readonly linkedPaths: readonly string[];
}

export interface ISimulationSnapshotSummary {
  readonly kind: FileRecordKind.SimulationSnapshot;
  readonly seed: number;
  readonly eventCount: number;
  readonly violationCount: number;
}

export interface IVaultBundleSummary {
  readonly kind: FileRecordKind.VaultBundle;
  readonly bundleVersion: string;
  readonly contentType: string;
  readonly itemCount: number;
  /** False for older-major exports: preserved, but flagged for separate tests. */
  readonly versionCompatible: boolean;
}

export type FileShapeSummary =
  | IReplayLogSummary
  | IReplayIndexSummary
  | ISimulationSnapshotSummary
  | IVaultBundleSummary;

export interface IFileRecord {
  readonly path: string;
  readonly kind: FileRecordKind;
  readonly size: number;
  /** Lowercase hex SHA-256 of the exact bytes. */
  readonly sha256: string;
  readonly summary: FileShapeSummary;
}

export interface IFileInventory {
  /** Records sorted by path (code-unit order). */
  readonly records: readonly IFileRecord[];
  /** Replay logs that no inventoried index links to (legacy or unindexed). */
  readonly unindexedReplayLogs: readonly string[];
}

/** Written last into the backup root; its presence marks a verified backup. */
export interface IFileBackupReceipt {
  readonly format: 'mekstation-file-cutover-backup';
  readonly formatVersion: 1;
  readonly inventory: IFileInventory;
}

export interface IFileReconciliation {
  readonly matched: readonly string[];
  readonly missing: readonly string[];
  readonly unexpected: readonly string[];
  readonly changed: readonly string[];
  readonly clean: boolean;
}

export type FileCutoverResult<T> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly failures: readonly IFileCutoverFailure[] };

export interface IFileCopyOutcome {
  /** Paths written by this run. */
  readonly copied: readonly string[];
  /** Paths already present with identical bytes (repeat run). */
  readonly alreadyPresent: readonly string[];
}
