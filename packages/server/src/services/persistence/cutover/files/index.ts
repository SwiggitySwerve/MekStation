/**
 * Copy-only cutover adapter for replay logs, replay indexes, simulation
 * snapshots and vault exports kept as files. See RULES.md.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */

export {
  BACKUP_FILES_DIR,
  BACKUP_RECEIPT_NAME,
  backupFiles,
  restoreFiles,
  verifyBackup,
} from './fileCutoverBackup';

export { inventoryFiles, reconcileInventories } from './fileCutoverInventory';
export {
  FileCutoverFailureCode,
  FileRecordKind,
} from '@/services/persistence/cutover/files/fileCutoverTypes';
export type {
  IFileCutoverFailure,
  IFileInventory,
  IFileRecordRequest,
} from '@/services/persistence/cutover/files/fileCutoverTypes';
export { analyzeFileHistory } from './fileHistoryAnalysis';
export { FileHistoryStatus } from '@/services/persistence/cutover/files/fileHistoryTypes';
export type {
  FileHistoryRecord,
  IFileHistoryReport,
} from '@/services/persistence/cutover/files/fileHistoryTypes';
