/**
 * Copy-only cutover adapter for replay logs, replay indexes, simulation
 * snapshots and vault exports kept as files. See RULES.md.
 *
 * @spec openspec/planning/ACTIVE-CHANGES-ROADMAP.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

export {
  BACKUP_FILES_DIR,
  BACKUP_RECEIPT_NAME,
  backupFiles,
  restoreFiles,
  verifyBackup,
} from './fileCutoverBackup';
export type {
  BackupResult,
  IBackupFilesInput,
  IRestoreFilesInput,
  RestoreResult,
} from './fileCutoverBackup';
export {
  inventoryFiles,
  reconcileInventories,
  requestsFor,
} from './fileCutoverInventory';
export { FileCutoverFailureCode, FileRecordKind } from './fileCutoverTypes';
export type {
  FileCutoverResult,
  FileShapeSummary,
  IFileBackupReceipt,
  IFileCopyOutcome,
  IFileCutoverFailure,
  IFileInventory,
  IFileReconciliation,
  IFileRecord,
  IFileRecordRequest,
} from './fileCutoverTypes';
export { FILE_HISTORY_LIMITS, analyzeFileHistory } from './fileHistoryAnalysis';
export { FileHistoryStatus } from './fileHistoryTypes';
export type {
  FileHistoryInput,
  FileHistoryRecord,
  HistoryOutcome,
  IFileHistoryIssue,
  IFileHistoryReport,
  IReplayIndexHistory,
  IReplayLogHistory,
  IReplayStreamIdentity,
  ISnapshotHistory,
  IVaultExportHistory,
} from './fileHistoryTypes';
