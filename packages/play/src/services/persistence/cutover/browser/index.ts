/**
 * Phase 5 browser-store conversion rehearsal: capture, back up, stage into
 * fresh copies and reconcile. Opt-in and offline: every call takes explicit
 * Storage / IDBFactory handles. Nothing here migrates or writes records.
 * `buildBrowserInventory` reads a verified snapshot semantically (ids,
 * versions, links, issues) for the migration coordinator to join with SQLite.
 */

export {
  captureBrowserStores,
  type ICaptureOptions,
} from './captureBrowserStores';
export {
  stageBrowserStores,
  type IStageOptions,
  type IStageProgress,
  type IStageTarget,
  type StageResult,
} from './stageBrowserStores';
export {
  readImportableSnapshot,
  replaceBrowserStores,
} from './replaceBrowserStores';
export {
  compareBrowserSnapshots,
  countSnapshotRecords,
  reconcileBrowserStores,
  ReconciliationDifferenceKind,
  type ILocationCount,
  type IReconciliationDifference,
  type IReconciliationReport,
} from './reconcileBrowserStores';
export {
  parseBrowserSnapshot,
  serializeBrowserSnapshot,
} from './browserSnapshotBackup';
export {
  DEFAULT_BROWSER_DATABASES,
  MEKSTATION_BROWSER_DB_NAME,
  MEKSTATION_BROWSER_DB_VERSION,
} from './browserStoreCatalog';
export { decodeStructuredValue } from './browserSnapshotCodec';
export {
  buildBrowserInventory,
  readBrowserInventorySource,
} from './buildBrowserInventory';
export { computeDesignContentHash } from './browserInventoryItems';
export {
  reportBrowserInventory,
  type IBrowserInventoryIssueTally,
  type IBrowserInventoryReport,
} from './browserInventoryReport';
export {
  BROWSER_INVENTORY_FORMAT,
  BROWSER_INVENTORY_FORMAT_VERSION,
  BrowserInventoryIssueCode,
  BrowserInventoryJoinFamily,
  BrowserInventoryKind,
  BrowserInventoryLinkKind,
  BrowserInventoryStatus,
  type BrowserInventoryLinkState,
  type BrowserInventoryResult,
  type IBrowserInventory,
  type IBrowserInventoryCampaign,
  type IBrowserInventoryCount,
  type IBrowserInventoryDatabase,
  type IBrowserInventoryIssue,
  type IBrowserInventoryItem,
  type IBrowserInventoryJoinKey,
  type IBrowserInventoryLink,
  type IBrowserInventorySource,
  type IBrowserInventoryVersions,
} from './browserInventoryTypes';
export {
  BrowserRecordCategory,
  BrowserRefusalCode,
  type CaptureResult,
  type IBrowserRefusal,
  type IBrowserStoreHandles,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type ICapturedStore,
  type IDatabaseSpec,
  type ILocalStorageEntry,
} from './browserStoreTypes';
