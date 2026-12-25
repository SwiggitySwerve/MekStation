/**
 * Read-only capture of browser storage before any destructive upgrade.
 *
 * Captures every localStorage key and every record of each known IndexedDB
 * database at whatever version it is found, keeping keys, schemas, declared
 * versions and exact values. Nothing is migrated, parsed into domain types or
 * written. Anything that cannot be reproduced exactly is refused, never
 * skipped: the whole capture fails and lists every refusal.
 */

import {
  openExistingDatabase,
  readAllStores,
  type IRawStoreRead,
} from './browserIdbRequests';
import { encodeStructuredValue } from './browserSnapshotCodec';
import {
  databaseProof,
  localStorageProof,
  snapshotProof,
  storeProof,
  valueProof,
} from './browserSnapshotProofs';
import {
  classifyLocalStorageKey,
  declaredVersions,
  DEFAULT_BROWSER_DATABASES,
} from './browserStoreCatalog';
import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type CaptureResult,
  type IBrowserRefusal,
  type IBrowserStoreHandles,
  type ICapturedDatabase,
  type ICapturedLocalStorage,
  type ICapturedRecord,
  type ICapturedStore,
  type IDatabaseSpec,
  type ILocalStorageEntry,
} from './browserStoreTypes';

export interface ICaptureOptions {
  readonly databases?: readonly IDatabaseSpec[];
  /**
   * Database names to read in place of each spec's name, e.g. to capture a
   * staged copy for reconciliation. Specs (versions, stores) still apply.
   */
  readonly databaseNames?: Readonly<Record<string, string>>;
  readonly now?: () => string;
  /** What the capture holds for a localStorage value; by default the value. */
  readonly storedText?: (value: string) => string;
}

/** Code-unit order, independent of the host locale. */
export function byName(a: { name: string }, b: { name: string }): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

export function errorText(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}

function captureLocalStorage(
  storage: Storage | null,
  refusals: IBrowserRefusal[],
  storedText: (value: string) => string,
): ICapturedLocalStorage {
  if (!storage) {
    return { present: false, entries: [], proof: localStorageProof(false, []) };
  }
  const entries: ILocalStorageEntry[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null) keys.push(key);
    }
    for (const key of keys.sort()) {
      const stored = storage.getItem(key);
      if (stored === null) {
        refusals.push({
          code: BrowserRefusalCode.CaptureInterrupted,
          location: 'localStorage',
          key,
          detail: 'Key disappeared while it was being read',
        });
        continue;
      }
      const value = storedText(stored);
      entries.push({
        key,
        value,
        ...classifyLocalStorageKey(key),
        ...declaredVersions(value),
        proof: valueProof(value),
      });
    }
  } catch (error) {
    refusals.push({
      code: BrowserRefusalCode.LocalStorageUnreadable,
      location: 'localStorage',
      detail: errorText(error),
    });
  }
  return { present: true, entries, proof: localStorageProof(true, entries) };
}

function captureStore(
  dbName: string,
  spec: IDatabaseSpec,
  raw: IRawStoreRead,
  refusals: IBrowserRefusal[],
): ICapturedStore | null {
  const location = `${dbName}/${raw.name}`;
  const category = spec.stores[raw.name];
  if (!category) {
    refusals.push({
      code: BrowserRefusalCode.UnrecognizedObjectStore,
      location,
      detail: `No owner in this build declares store "${raw.name}"`,
    });
    return null;
  }
  if (raw.autoIncrement) {
    refusals.push({
      code: BrowserRefusalCode.AutoIncrementStore,
      location,
      detail: 'Key generator state cannot be captured exactly',
    });
    return null;
  }
  if (raw.keys.length !== raw.values.length) {
    refusals.push({
      code: BrowserRefusalCode.CaptureInterrupted,
      location,
      detail: `${raw.keys.length} keys but ${raw.values.length} values`,
    });
    return null;
  }
  const records: ICapturedRecord[] = [];
  raw.keys.forEach((rawKey, i) => {
    const key = encodeStructuredValue(rawKey, '$key');
    const value = encodeStructuredValue(raw.values[i]);
    const failed = !key.ok ? key : !value.ok ? value : null;
    if (failed && !failed.ok) {
      refusals.push({
        code: BrowserRefusalCode.UnsupportedValue,
        location,
        key: key.ok ? key.encoded : `#${i}`,
        detail: `${failed.reason} at ${failed.path}`,
      });
      return;
    }
    if (key.ok && value.ok) {
      records.push({
        key: key.encoded,
        value: value.encoded,
        proof: valueProof(value.encoded),
      });
    }
  });
  const store = {
    name: raw.name,
    category,
    keyPath: raw.keyPath,
    autoIncrement: raw.autoIncrement,
    indexes: [...raw.indexes].sort(byName),
    records,
  };
  return { ...store, proof: storeProof(store) };
}

async function captureDatabase(
  factory: IDBFactory | null,
  spec: IDatabaseSpec,
  dbName: string,
  refusals: IBrowserRefusal[],
): Promise<ICapturedDatabase> {
  const absent = { name: spec.name, present: false, version: null, stores: [] };
  if (!factory) return { ...absent, proof: databaseProof(absent) };
  let db: IDBDatabase | null;
  try {
    db = await openExistingDatabase(factory, dbName);
  } catch (error) {
    refusals.push({
      code: BrowserRefusalCode.DatabaseUnreadable,
      location: dbName,
      detail: errorText(error),
    });
    return { ...absent, proof: databaseProof(absent) };
  }
  if (!db) return { ...absent, proof: databaseProof(absent) };
  try {
    if (db.version > spec.maxVersion) {
      refusals.push({
        code: BrowserRefusalCode.UnsupportedDatabaseVersion,
        location: dbName,
        detail: `Version ${db.version} is newer than ${spec.maxVersion}`,
      });
    }
    const raws = await readAllStores(db);
    const stores = raws
      .map((raw) => captureStore(dbName, spec, raw, refusals))
      .filter((store): store is ICapturedStore => store !== null)
      .sort(byName);
    const captured = {
      name: spec.name,
      present: true,
      version: db.version,
      stores,
    };
    return { ...captured, proof: databaseProof(captured) };
  } catch (error) {
    refusals.push({
      code: BrowserRefusalCode.CaptureInterrupted,
      location: dbName,
      detail: errorText(error),
    });
    return { ...absent, proof: databaseProof(absent) };
  } finally {
    db.close();
  }
}

export async function captureBrowserStores(
  handles: IBrowserStoreHandles,
  options: ICaptureOptions = {},
): Promise<CaptureResult> {
  const refusals: IBrowserRefusal[] = [];
  const specs = options.databases ?? DEFAULT_BROWSER_DATABASES;
  const localStorage = captureLocalStorage(
    handles.localStorage,
    refusals,
    options.storedText ?? ((value) => value),
  );
  const databases: ICapturedDatabase[] = [];
  for (const spec of specs) {
    const dbName = options.databaseNames?.[spec.name] ?? spec.name;
    databases.push(
      await captureDatabase(handles.indexedDB, spec, dbName, refusals),
    );
  }
  if (refusals.length > 0) return { ok: false, refusals };
  return {
    ok: true,
    snapshot: {
      format: BROWSER_SNAPSHOT_FORMAT,
      formatVersion: BROWSER_SNAPSHOT_FORMAT_VERSION,
      capturedAt: (options.now ?? (() => new Date().toISOString()))(),
      localStorage,
      databases,
      proof: snapshotProof(localStorage, databases),
    },
  };
}
