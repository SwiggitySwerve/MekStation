/**
 * Offline SQLite copy, staging and restore boundary for the Phase 5
 * cutover. See README.md in this folder for the operating requirements.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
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
export {
  SqliteCopyError,
  SqliteCopyErrorCode,
} from '@/services/persistence/cutover/sqlite/sqliteCopyErrors';
export {
  SqliteCopyStage,
  SqliteOriginalRole,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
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
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
