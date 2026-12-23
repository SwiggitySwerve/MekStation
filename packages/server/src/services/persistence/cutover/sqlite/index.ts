/**
 * Offline SQLite copy, staging and restore boundary for the Phase 5
 * cutover. See README.md in this folder for the operating requirements.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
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
export { SqliteCopyStage } from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
export type {
  ICreateSqliteCopyRunOptions,
  ISqliteCopyRunResult,
  ISqliteDatabaseInventory,
  ISqliteSchemaEntry,
  ISqliteTableInventory,
  ISqliteVerificationScope,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';
