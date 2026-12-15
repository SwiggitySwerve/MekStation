/**
 * Offline SQLite copy, staging and restore boundary for the Phase 5
 * cutover. See README.md in this folder for the operating requirements.
 *
 * @spec openspec/planning/ACTIVE-CHANGES-ROADMAP.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
export { createSqliteCopyRun } from './createSqliteCopyRun';
export {
  createSqliteStagingCopy,
  restoreSqliteCopyRun,
} from './restoreSqliteCopyRun';
export {
  createSqliteVerificationScope,
  verifySqliteCopyRun,
} from './verifySqliteCopyRun';
export {
  compareSqliteInventories,
  inventorySqliteDatabase,
} from './sqliteInventory';
export { SqliteCopyError, SqliteCopyErrorCode } from './sqliteCopyErrors';
export { SqliteCopyStage, SqliteOriginalRole } from './sqliteCopy.types';
export type {
  ICreateSqliteCopyRunOptions,
  ICreateSqliteStagingCopyOptions,
  IRestoreSqliteCopyRunOptions,
  ISqliteCopyDatabaseEntry,
  ISqliteCopyHooks,
  ISqliteCopyManifest,
  ISqliteCopyRunResult,
  ISqliteCopySource,
  ISqliteDatabaseInventory,
  ISqliteEdgeInventory,
  ISqliteFileRecord,
  ISqliteOriginalRecord,
  ISqliteRestoredDatabase,
  ISqliteRestoreResult,
  ISqliteRunVerification,
  ISqliteSchemaEntry,
  ISqliteStagingResult,
  ISqliteTableInventory,
  ISqliteVerificationScope,
  ISqliteWriteQuiescence,
  IVerifySqliteCopyRunOptions,
  SqliteTableKeys,
} from './sqliteCopy.types';
