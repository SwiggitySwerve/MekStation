/**
 * Contracts for the Phase 5 browser-store conversion rehearsal.
 *
 * A snapshot holds every captured value as a string (localStorage values as
 * stored, IndexedDB keys and values through the exact codec), so it can be
 * written to a backup file and checked again later without a browser.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

export const BROWSER_SNAPSHOT_FORMAT = 'mekstation-browser-store-snapshot';
export const BROWSER_SNAPSHOT_FORMAT_VERSION = 1;

/** Explicit handles; the adapter never reads `window` or global factories. */
export interface IBrowserStoreHandles {
  readonly localStorage: Storage | null;
  readonly indexedDB: IDBFactory | null;
}

export enum BrowserRecordCategory {
  CampaignIndex = 'campaign-index',
  CampaignRecord = 'campaign-record',
  CampaignMissions = 'campaign-missions',
  CampaignForces = 'campaign-forces',
  Roster = 'roster',
  Awards = 'awards',
  UnitDraft = 'unit-draft',
  EditorTabs = 'editor-tabs',
  QuickGame = 'quick-game',
  CustomUnits = 'custom-units',
  UnitMetadata = 'unit-metadata',
  Formulas = 'formulas',
  Pilots = 'pilots',
  CampaignInstances = 'campaign-instances',
  Quarantine = 'quarantine',
  MatchEvents = 'match-events',
  Matches = 'matches',
  PendingPublications = 'pending-publications',
  Other = 'other',
}

export interface IDatabaseSpec {
  readonly name: string;
  /** Highest version this build's owner creates; newer is refused. */
  readonly maxVersion: number;
  readonly stores: Readonly<Record<string, BrowserRecordCategory>>;
}

export interface ILocalStorageEntry {
  readonly key: string;
  readonly value: string;
  readonly category: BrowserRecordCategory;
  /** True for a `<key>.lifecycle` slot written by lifecycleAwareStorage. */
  readonly lifecycleSlot: boolean;
  /** Zustand persist envelope `version`, when the value declares one. */
  readonly envelopeVersion: number | null;
  /** `state.schemaVersion`, when the value declares one. */
  readonly schemaVersion: number | null;
  readonly proof: string;
}

export interface ICapturedLocalStorage {
  readonly present: boolean;
  readonly entries: readonly ILocalStorageEntry[];
  readonly proof: string;
}

export interface ICapturedIndex {
  readonly name: string;
  readonly keyPath: string | readonly string[];
  readonly unique: boolean;
  readonly multiEntry: boolean;
}

export interface ICapturedRecord {
  readonly key: string;
  readonly value: string;
  readonly proof: string;
}

export interface ICapturedStore {
  readonly name: string;
  readonly category: BrowserRecordCategory;
  readonly keyPath: string | readonly string[] | null;
  readonly autoIncrement: boolean;
  readonly indexes: readonly ICapturedIndex[];
  readonly records: readonly ICapturedRecord[];
  readonly proof: string;
}

export interface ICapturedDatabase {
  readonly name: string;
  readonly present: boolean;
  readonly version: number | null;
  readonly stores: readonly ICapturedStore[];
  readonly proof: string;
}

export interface IBrowserStoreSnapshot {
  readonly format: typeof BROWSER_SNAPSHOT_FORMAT;
  readonly formatVersion: typeof BROWSER_SNAPSHOT_FORMAT_VERSION;
  readonly capturedAt: string;
  readonly localStorage: ICapturedLocalStorage;
  readonly databases: readonly ICapturedDatabase[];
  readonly proof: string;
}

export enum BrowserRefusalCode {
  LocalStorageUnreadable = 'local_storage_unreadable',
  DatabaseUnreadable = 'database_unreadable',
  UnsupportedDatabaseVersion = 'unsupported_database_version',
  UnrecognizedObjectStore = 'unrecognized_object_store',
  AutoIncrementStore = 'auto_increment_store',
  UnsupportedValue = 'unsupported_value',
  CaptureInterrupted = 'capture_interrupted',
  InvalidSnapshot = 'invalid_snapshot',
  ProofMismatch = 'proof_mismatch',
  TargetIsSource = 'target_is_source',
  TargetNotFresh = 'target_not_fresh',
  TargetSchemaMismatch = 'target_schema_mismatch',
  TargetForeignEntry = 'target_foreign_entry',
  KeyCollision = 'key_collision',
}

export interface IBrowserRefusal {
  readonly code: BrowserRefusalCode;
  /** `localStorage`, `<db>` or `<db>/<store>`. */
  readonly location: string;
  readonly key?: string;
  readonly detail: string;
}

export type CaptureResult =
  | { readonly ok: true; readonly snapshot: IBrowserStoreSnapshot }
  | { readonly ok: false; readonly refusals: readonly IBrowserRefusal[] };

export interface ICategoryCount {
  readonly category: BrowserRecordCategory;
  readonly count: number;
}
