/**
 * Replaces everything in browser storage with a snapshot, for the desktop
 * app's data import. `stageBrowserStores` only writes into fresh copies; this
 * one overwrites the live stores, so the caller must hold a snapshot of what
 * was there.
 */

import { withPackedLogs } from '@/lib/campaign/persistence/waitingLogs';

import {
  openExistingDatabase,
  openFreshOrSameVersion,
} from './browserIdbRequests';
import { parseBrowserSnapshot } from './browserSnapshotBackup';
import { decodeStructuredValue } from './browserSnapshotCodec';
import { DEFAULT_BROWSER_DATABASES } from './browserStoreCatalog';
import {
  type IBrowserStoreHandles,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
} from './browserStoreTypes';
import { createSchema } from './stageBrowserStores';

/**
 * Reads snapshot text from outside. Throws, in words for the player, when it
 * is damaged or holds databases this build does not know.
 */
export function readImportableSnapshot(text: string): IBrowserStoreSnapshot {
  const parsed = parseBrowserSnapshot(text);
  if (!parsed.ok) throw new Error('The page data in the file is damaged.');
  for (const database of parsed.snapshot.databases) {
    const known = DEFAULT_BROWSER_DATABASES.find(
      (spec) => spec.name === database.name,
    );
    if (!known || (database.version ?? 0) > known.maxVersion) {
      throw new Error(
        'The page data in the file was saved by a newer version of MekStation. Update MekStation to import it.',
      );
    }
  }
  return parsed.snapshot;
}

/** Clears and refills one database in a single transaction. */
async function replaceDatabase(
  factory: IDBFactory,
  captured: ICapturedDatabase,
): Promise<void> {
  let db = await openExistingDatabase(factory, captured.name);
  if (!db) {
    if (!captured.present) return;
    db = await openFreshOrSameVersion(
      factory,
      captured.name,
      captured.version ?? 1,
      (created) => createSchema(created, captured),
    );
  }
  try {
    const names = Array.from(db.objectStoreNames);
    const missing = captured.stores.find(
      (store) => store.records.length > 0 && !names.includes(store.name),
    );
    if (missing) throw new Error(`There is no place for ${missing.name}.`);
    if (names.length === 0) return;
    const open = db;
    await new Promise<void>((resolve, reject) => {
      const transaction = open.transaction(names, 'readwrite');
      const failed = () =>
        reject(transaction.error ?? new Error('Writing page data failed.'));
      transaction.oncomplete = () => resolve();
      transaction.onabort = failed;
      transaction.onerror = failed;
      for (const name of names) {
        const objectStore = transaction.objectStore(name);
        objectStore.clear();
        const store = captured.stores.find((item) => item.name === name);
        for (const record of store?.records ?? []) {
          const value = decodeStructuredValue(record.value);
          if (objectStore.keyPath === null) {
            objectStore.put(
              value,
              decodeStructuredValue(record.key) as IDBValidKey,
            );
          } else objectStore.put(value);
        }
      }
    });
  } finally {
    db.close();
  }
}

/**
 * Makes browser storage hold what the snapshot holds. Running it again after
 * an interruption gives the same result. Entries that do not fit are written
 * with the logs of waiting battles packed, as the app stores them itself. A
 * localStorage too full for that is left as it was.
 */
export async function replaceBrowserStores(
  snapshot: IBrowserStoreSnapshot,
  { indexedDB, localStorage }: IBrowserStoreHandles,
): Promise<void> {
  if (indexedDB) {
    for (const captured of snapshot.databases) {
      await replaceDatabase(indexedDB, captured);
    }
  }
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
