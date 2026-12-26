/**
 * Read-only capture of browser storage before any destructive upgrade.
 *
 * Captures every localStorage key and every record of each known IndexedDB
 * database at whatever version it is found, keeping keys, schemas, declared
 * versions and exact values. Nothing is migrated, parsed into domain types or
 * written. Anything that cannot be reproduced exactly is refused, never
 * skipped: the whole capture fails and lists every refusal.
 *
 * With `write` the snapshot leaves as text while it is read, so its size does
 * not matter. The text is the one `serializeBrowserSnapshot` makes.
 */

import {
  countDatabaseRecords,
  holdOpen,
  openExistingDatabase,
  readStoreInBatches,
  storeShape,
  transactionEnd,
} from './browserIdbRequests';
import { encodeStructuredValue } from './browserSnapshotCodec';
import {
  databaseProof,
  localStorageProof,
  snapshotProof,
  startStoreProof,
  valueProof,
} from './browserSnapshotProofs';
import { SnapshotText, type WritePart } from './browserSnapshotText';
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
  /**
   * Takes the snapshot as text, in parts. The snapshot returned then holds no
   * records. Parts written before a refusal are worthless.
   */
  readonly write?: WritePart;
  /** Told how many records have been read so far. */
  readonly onProgress?: (records: number) => void;
  /** What the capture holds for a localStorage value; by default the value. */
  readonly storedText?: (value: string) => string;
}

/** What the readers of one capture share. */
interface ICapture {
  readonly refusals: IBrowserRefusal[];
  readonly text: SnapshotText | null;
  readonly countRecords: (added: number) => void;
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

async function captureStore(
  dbName: string,
  spec: IDatabaseSpec,
  store: IDBObjectStore,
  { refusals, text, countRecords }: ICapture,
): Promise<ICapturedStore | null> {
  const location = `${dbName}/${store.name}`;
  const category = spec.stores[store.name];
  if (!category) {
    refusals.push({
      code: BrowserRefusalCode.UnrecognizedObjectStore,
      location,
      detail: `No owner in this build declares store "${store.name}"`,
    });
    return null;
  }
  if (store.autoIncrement) {
    refusals.push({
      code: BrowserRefusalCode.AutoIncrementStore,
      location,
      detail: 'Key generator state cannot be captured exactly',
    });
    return null;
  }
  const { name, keyPath, autoIncrement, indexes } = storeShape(store);
  const head = {
    name,
    category,
    keyPath,
    autoIncrement,
    indexes: [...indexes].sort(byName),
  };
  const proof = startStoreProof(head);
  const records: ICapturedRecord[] = [];
  let read = 0;
  text?.open(head, 'records');
  await readStoreInBatches(store, async (keys, values) => {
    if (keys.length !== values.length) {
      throw new Error(`${keys.length} keys but ${values.length} values`);
    }
    keys.forEach((rawKey, i) => {
      const key = encodeStructuredValue(rawKey, '$key');
      const value = encodeStructuredValue(values[i]);
      const failed = !key.ok ? key : !value.ok ? value : null;
      if (failed && !failed.ok) {
        refusals.push({
          code: BrowserRefusalCode.UnsupportedValue,
          location,
          key: key.ok ? key.encoded : `#${read + i}`,
          detail: `${failed.reason} at ${failed.path}`,
        });
        return;
      }
      if (!key.ok || !value.ok) return;
      const record = {
        key: key.encoded,
        value: value.encoded,
        proof: valueProof(value.encoded),
      };
      proof.add(record);
      if (text) text.item(record);
      else records.push(record);
    });
    read += keys.length;
    countRecords(keys.length);
    const writing = text?.writeFull();
    if (writing) await holdOpen(store, writing);
  });
  const captured = { ...head, records, proof: proof.finish() };
  text?.close(captured.proof);
  return captured;
}

async function captureDatabase(
  factory: IDBFactory | null,
  spec: IDatabaseSpec,
  dbName: string,
  capture: ICapture,
): Promise<ICapturedDatabase> {
  const { refusals, text } = capture;
  const absent = (): ICapturedDatabase => {
    const database = {
      name: spec.name,
      present: false,
      version: null,
      stores: [],
    };
    const captured = { ...database, proof: databaseProof(database) };
    text?.item(captured);
    return captured;
  };
  if (!factory) return absent();
  let db: IDBDatabase | null;
  try {
    db = await openExistingDatabase(factory, dbName);
  } catch (error) {
    refusals.push({
      code: BrowserRefusalCode.DatabaseUnreadable,
      location: dbName,
      detail: errorText(error),
    });
    return absent();
  }
  if (!db) return absent();
  try {
    if (db.version > spec.maxVersion) {
      refusals.push({
        code: BrowserRefusalCode.UnsupportedDatabaseVersion,
        location: dbName,
        detail: `Version ${db.version} is newer than ${spec.maxVersion}`,
      });
    }
    const head = { name: spec.name, present: true, version: db.version };
    const names = Array.from(db.objectStoreNames).sort();
    const stores: ICapturedStore[] = [];
    text?.open(head, 'stores');
    if (names.length > 0) {
      // One transaction, so that all stores are read as of the same moment.
      const transaction = db.transaction(names, 'readonly');
      const ended = transactionEnd(transaction);
      // A failed read is reported by the read itself.
      ended.catch(() => undefined);
      for (const name of names) {
        const store = await captureStore(
          dbName,
          spec,
          transaction.objectStore(name),
          capture,
        );
        if (store) stores.push(store);
      }
      await ended;
    }
    const proof = databaseProof({ ...head, stores });
    text?.close(proof);
    return { ...head, stores, proof };
  } catch (error) {
    if (text?.failed) throw error;
    refusals.push({
      code: BrowserRefusalCode.CaptureInterrupted,
      location: dbName,
      detail: errorText(error),
    });
    return absent();
  } finally {
    db.close();
  }
}

/** How many records a capture would hold. */
export async function countBrowserRecords({
  localStorage,
  indexedDB,
}: IBrowserStoreHandles): Promise<number> {
  let records = localStorage?.length ?? 0;
  if (!indexedDB) return records;
  for (const { name } of DEFAULT_BROWSER_DATABASES) {
    const db = await openExistingDatabase(indexedDB, name);
    if (!db) continue;
    try {
      records += await countDatabaseRecords(db);
    } finally {
      db.close();
    }
  }
  return records;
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
  const text = options.write ? new SnapshotText(options.write) : null;
  let records = 0;
  const countRecords = (added: number) => {
    records += added;
    options.onProgress?.(records);
  };
  countRecords(localStorage.entries.length);
  const head = {
    format: BROWSER_SNAPSHOT_FORMAT,
    formatVersion: BROWSER_SNAPSHOT_FORMAT_VERSION,
    capturedAt: (options.now ?? (() => new Date().toISOString()))(),
    localStorage,
  } as const;
  text?.open(head, 'databases');
  for (const spec of specs) {
    const dbName = options.databaseNames?.[spec.name] ?? spec.name;
    databases.push(
      await captureDatabase(handles.indexedDB, spec, dbName, {
        refusals,
        text,
        countRecords,
      }),
    );
  }
  if (refusals.length > 0) return { ok: false, refusals };
  const proof = snapshotProof(localStorage, databases);
  text?.close(proof);
  await text?.writeRest();
  return { ok: true, snapshot: { ...head, databases, proof } };
}
