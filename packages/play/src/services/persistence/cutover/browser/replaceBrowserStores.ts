/**
 * Replaces everything in browser storage with a snapshot, for the desktop
 * app's data import. `stageBrowserStores` only writes into fresh copies; this
 * one overwrites the live stores, so the caller must hold a snapshot of what
 * was there.
 */

import { withPackedLogs } from '@/lib/campaign/persistence/waitingLogs';

import {
  holdOpen,
  openExistingDatabase,
  openFreshOrSameVersion,
  transactionEnd,
} from './browserIdbRequests';
import { decodeStructuredValue } from './browserSnapshotCodec';
import {
  type IBrowserStoreHandles,
  type ICapturedDatabase,
  type ICapturedRecord,
  type ICapturedStore,
} from './browserStoreTypes';
import {
  type ISnapshotReader,
  readBrowserSnapshot,
  type SnapshotSource,
} from './readBrowserSnapshot';
import { createSchema } from './stageBrowserStores';

/** Clears and refills one database in a single transaction. */
class DatabaseReplacement {
  private readonly stores = new Map<string, IDBObjectStore>();
  private readonly transaction: IDBTransaction;
  private readonly end: Promise<void>;

  constructor(
    private readonly db: IDBDatabase,
    names: string[],
  ) {
    this.transaction = db.transaction(names, 'readwrite');
    this.end = transactionEnd(this.transaction);
    // Reported by `commit` or `undo`.
    this.end.catch(() => undefined);
    for (const name of names) {
      const store = this.transaction.objectStore(name);
      this.stores.set(name, store);
      store.clear();
    }
  }

  put({ name }: ICapturedStore, record: ICapturedRecord): void {
    const store = this.stores.get(name);
    if (!store) throw new Error(`There is no place for ${name}.`);
    const value = decodeStructuredValue(record.value);
    if (store.keyPath === null) {
      store.put(value, decodeStructuredValue(record.key) as IDBValidKey);
    } else store.put(value);
  }

  /** Waits for `work`, which brings more records, in the transaction. */
  during<T>(work: Promise<T>): Promise<T> {
    const [store] = this.stores.values();
    return store ? holdOpen(store, work) : work;
  }

  async commit(): Promise<void> {
    await this.end;
    this.db.close();
  }

  /** Leaves the database as it was. Returns why, when storage gave up. */
  async undo(): Promise<DOMException | null> {
    try {
      this.transaction.abort();
    } catch {
      // It is over already.
    }
    await this.end.catch(() => undefined);
    this.db.close();
    return this.transaction.error;
  }
}

/** The database a snapshot's records go to; null when there is none to fill. */
async function openTarget(
  factory: IDBFactory,
  captured: ICapturedDatabase,
): Promise<DatabaseReplacement | null> {
  const db =
    (await openExistingDatabase(factory, captured.name)) ??
    (captured.present
      ? await openFreshOrSameVersion(
          factory,
          captured.name,
          captured.version ?? 1,
          (created) => createSchema(created, captured),
        )
      : null);
  const names = Array.from(db?.objectStoreNames ?? []);
  if (db && names.length > 0) return new DatabaseReplacement(db, names);
  db?.close();
  return null;
}

async function replaceDatabases(
  source: SnapshotSource,
  factory: IDBFactory,
  databases: readonly ICapturedDatabase[],
): Promise<void> {
  const open: { target: DatabaseReplacement | null } = { target: null };
  const reader: ISnapshotReader = {
    openDatabase: async ({ name }) => {
      const captured = databases.find((database) => database.name === name);
      open.target = captured ? await openTarget(factory, captured) : null;
    },
    record: (store, record) => {
      if (!open.target) {
        throw new Error(`There is no place for ${store.name}.`);
      }
      open.target.put(store, record);
    },
    closeDatabase: async () => {
      await open.target?.commit();
      open.target = null;
    },
  };
  try {
    await readBrowserSnapshot((at) => {
      const bytes = source(at);
      return open.target?.during(bytes) ?? bytes;
    }, reader);
  } catch (error) {
    throw (await open.target?.undo()) ?? error;
  }
}

/**
 * Makes browser storage hold what the snapshot holds. All of it is read and
 * checked once before anything changes, and again while it is written. Running
 * it again after an interruption gives the same result. Entries that do not fit
 * are written with the logs of waiting battles packed, as the app stores them
 * itself. A localStorage too full for that is left as it was.
 */
export async function replaceBrowserStores(
  source: SnapshotSource,
  { indexedDB, localStorage }: IBrowserStoreHandles,
): Promise<void> {
  const { snapshot } = await readBrowserSnapshot(source);
  if (indexedDB) await replaceDatabases(source, indexedDB, snapshot.databases);
  if (!localStorage) return;
  const before = Array.from({ length: localStorage.length }, (_, index) =>
    localStorage.key(index),
  )
    .filter((key): key is string => key !== null)
    .map((key) => [key, localStorage.getItem(key) ?? ''] as const);
  const write = (entries: Iterable<readonly [string, string]>) => {
    localStorage.clear();
    for (const [key, value] of entries) localStorage.setItem(key, value);
  };
  const entries = snapshot.localStorage.entries.map(
    ({ key, value }) => [key, value] as const,
  );
  try {
    try {
      write(entries);
    } catch (error) {
      const smaller = entries.map(
        ([key, value]) => [key, withPackedLogs(value)] as const,
      );
      if (smaller.every(([, value], i) => value === entries[i]?.[1]))
        throw error;
      write(smaller);
    }
  } catch (error) {
    write(before);
    throw error;
  }
}
