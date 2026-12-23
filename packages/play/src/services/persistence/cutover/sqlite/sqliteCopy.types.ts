/**
 * Types for the offline SQLite copy, staging and restore boundary.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

export enum SqliteCopyStage {
  Fingerprinted = 'fingerprinted',
  OriginalsRetained = 'originals-retained',
  SnapshotWritten = 'snapshot-written',
  Inventoried = 'inventoried',
  ManifestWritten = 'manifest-written',
  StagingCopied = 'staging-copied',
  RestoreVerified = 'restore-verified',
}

export enum SqliteOriginalRole {
  Main = 'main',
  Wal = 'wal',
  Shm = 'shm',
  Journal = 'journal',
}

/** Test seam: called after each durable stage; a throw simulates a crash. */
export interface ISqliteCopyHooks {
  readonly afterStage?: (stage: SqliteCopyStage) => void | Promise<void>;
}

export interface ISqliteCopySource {
  /** Lowercase name used for files in the run, such as `campaign` or `match`. */
  readonly label: string;
  /** Absolute path to the main database file. Never defaulted. */
  readonly path: string;
}

/**
 * The caller's statement that every writer of every source has stopped.
 * The run also detects writes during the copy, but it cannot stop them.
 */
export interface ISqliteWriteQuiescence {
  readonly writersStopped: true;
  readonly note?: string;
}

export interface ICreateSqliteCopyRunOptions {
  readonly sources: readonly ISqliteCopySource[];
  readonly destinationDir: string;
  readonly quiescence: ISqliteWriteQuiescence;
  readonly hooks?: ISqliteCopyHooks;
}

export interface ISqliteSchemaEntry {
  readonly type: string;
  readonly name: string;
  readonly tableName: string;
  readonly sql: string | null;
}

export interface ISqliteTableInventory {
  readonly name: string;
  /** True for virtual tables; their content lives in shadow tables. */
  readonly virtual: boolean;
  readonly columns: readonly string[];
  readonly keyColumns: readonly string[];
  readonly rowCount: number;
  readonly contentHash: string;
  readonly keyHash: string;
}

export interface ISqliteEdgeInventory {
  readonly fromTable: string;
  readonly foreignKeyId: number;
  readonly toTable: string;
  readonly fromColumns: readonly string[];
  /** `null` entries reference the parent's primary key. */
  readonly toColumns: readonly (string | null)[];
  /** Child rows whose reference columns are all non-null. */
  readonly edgeCount: number;
  readonly edgeHash: string;
  /** Rows `PRAGMA foreign_key_check` reports for this constraint. */
  readonly danglingCount: number;
}

export interface ISqliteDatabaseInventory {
  readonly integrity: readonly string[];
  readonly userVersion: number;
  readonly schemaHash: string;
  readonly schema: readonly ISqliteSchemaEntry[];
  readonly tables: readonly ISqliteTableInventory[];
  readonly edges: readonly ISqliteEdgeInventory[];
  readonly foreignKeyViolations: number;
  readonly contentHash: string;
}

/** Sorted, canonically encoded key tuples per table. */
export type SqliteTableKeys = Readonly<Record<string, readonly string[]>>;

export interface ISqliteFileRecord {
  /** Path relative to the run directory, `/`-separated. */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ISqliteOriginalRecord extends ISqliteFileRecord {
  readonly role: SqliteOriginalRole;
  readonly sourcePath: string;
}

export interface ISqliteCopyDatabaseEntry {
  readonly label: string;
  readonly sourcePath: string;
  readonly originals: readonly ISqliteOriginalRecord[];
  readonly snapshot: ISqliteFileRecord;
  readonly keysFile: ISqliteFileRecord;
  readonly inventory: ISqliteDatabaseInventory;
}

export interface ISqliteCopyManifestBody {
  readonly format: string;
  readonly runId: string;
  readonly createdAt: string;
  readonly quiescence: ISqliteWriteQuiescence & {
    readonly sourcesStableDuringCopy: true;
  };
  readonly databases: readonly ISqliteCopyDatabaseEntry[];
}

export interface ISqliteCopyManifest extends ISqliteCopyManifestBody {
  readonly manifestHash: string;
}

export interface ISqliteCopyRunResult {
  readonly runDir: string;
  /** The manifest hash. Record it outside the run to detect rewrites. */
  readonly runHash: string;
  readonly reused: boolean;
  readonly manifest: ISqliteCopyManifest;
  /** Leftover `.partial-*` directories from interrupted runs; never read. */
  readonly incompleteRuns: readonly string[];
}

/**
 * Caller-owned per-attempt proof scope for immutable backup snapshots.
 * Created via `createSqliteVerificationScope()` and discarded after the
 * attempt; never stored process-globally.
 */
export interface ISqliteVerificationScope {
  readonly kind: 'sqlite-verification-scope';
}

export interface IVerifySqliteCopyRunOptions {
  readonly runDir: string;
  readonly expectedRunHash?: string;
  readonly verificationScope?: ISqliteVerificationScope;
}

export interface ISqliteRunVerification {
  readonly ok: boolean;
  readonly problems: readonly string[];
  readonly runHash?: string;
  readonly manifest?: ISqliteCopyManifest;
}

export interface ICreateSqliteStagingCopyOptions {
  readonly runDir: string;
  /** Must not exist yet, or be empty. Created atomically. */
  readonly stagingDir: string;
  readonly expectedRunHash?: string;
  readonly labels?: readonly string[];
  readonly hooks?: ISqliteCopyHooks;
  readonly verificationScope?: ISqliteVerificationScope;
}

export interface ISqliteStagingResult {
  readonly stagingDir: string;
  readonly fromRunHash: string;
  /** Initial inventory of each verified snapshot, sealed by fromRunHash. */
  readonly inventoryHashes: Readonly<Record<string, string>>;
  /** Label to absolute staging database path. */
  readonly databases: Readonly<Record<string, string>>;
}

export interface IRestoreSqliteCopyRunOptions {
  readonly runDir: string;
  /** Must not exist yet, or be empty, and must not hold a source. */
  readonly targetDir: string;
  readonly expectedRunHash?: string;
  readonly labels?: readonly string[];
  readonly hooks?: ISqliteCopyHooks;
  readonly verificationScope?: ISqliteVerificationScope;
}

export interface ISqliteRestoredDatabase {
  readonly label: string;
  readonly path: string;
  readonly sha256: string;
  readonly differences: readonly string[];
}

export interface ISqliteRestoreResult {
  readonly targetDir: string;
  readonly fromRunHash: string;
  readonly databases: readonly ISqliteRestoredDatabase[];
}
