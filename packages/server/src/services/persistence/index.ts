/**
 * Persistence Services Exports
 *
 * @spec openspec/specs/persistence-services/spec.md
 */

export {
  IndexedDBService,
  getIndexedDBService,
  _resetIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';
export type { IIndexedDBService } from '@/services/persistence/IndexedDBService';

export {
  FileService,
  getFileService,
  _resetFileService,
} from '@/services/persistence/FileService';
export type { IFileService } from '@/services/persistence/FileService';

export {
  SQLiteService,
  getSQLiteService,
  resetSQLiteService,
  DATABASE_CONFIG,
} from './SQLiteService';
export type {
  ISQLiteService,
  IDatabaseConfig,
  IMigration,
} from './SQLiteService';
