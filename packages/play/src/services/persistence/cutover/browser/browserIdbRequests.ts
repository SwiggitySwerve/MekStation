/**
 * Promise wrappers over raw IndexedDB requests for the rehearsal. They take
 * an explicit IDBFactory and never touch the global one.
 */

export class IdbOpenRefused extends Error {
  constructor(
    readonly reason: 'absent' | 'not_fresh' | 'newer',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Opens a database at its current version without creating or upgrading it.
 * A missing database starts an upgrade from 0; that upgrade is aborted, so
 * the source profile is left exactly as found and `null` is returned.
 */
export function openExistingDatabase(
  factory: IDBFactory,
  name: string,
): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    let wasAbsent = false;
    const request = factory.open(name);
    request.onupgradeneeded = () => {
      wasAbsent = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => {
      const db = request.result;
      // Never hold up the app's own upgrade: close as soon as it asks.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = (event) => {
      event.preventDefault();
      if (wasAbsent) resolve(null);
      else reject(request.error ?? new Error(`Cannot open ${name}`));
    };
  });
}

/**
 * Opens `name` at `version` only if it is absent (then `create` builds its
 * schema) or already exactly at `version`. An existing older database is
 * never upgraded and a newer one is never opened.
 */
export function openFreshOrSameVersion(
  factory: IDBFactory,
  name: string,
  version: number,
  create: (db: IDBDatabase) => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let refusal: IdbOpenRefused | null = null;
    const request = factory.open(name, version);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion !== 0) {
        refusal = new IdbOpenRefused(
          'not_fresh',
          `${name} exists at version ${event.oldVersion}, not ${version}`,
        );
        request.transaction?.abort();
        return;
      }
      create(request.result);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = (event) => {
      event.preventDefault();
      if (refusal) reject(refusal);
      else if (request.error?.name === 'VersionError') {
        reject(new IdbOpenRefused('newer', `${name} is newer than ${version}`));
      } else reject(request.error ?? new Error(`Cannot open ${name}`));
    };
    request.onblocked = () =>
      reject(new Error(`Opening ${name} is blocked by another connection`));
  });
}

function keyPathOf(
  keyPath: string | string[] | null,
): string | readonly string[] | null {
  if (keyPath === null || typeof keyPath === 'string') return keyPath;
  return [...keyPath];
}

export interface IStoreShape {
  readonly name: string;
  readonly keyPath: string | readonly string[] | null;
  readonly autoIncrement: boolean;
  readonly indexes: readonly {
    readonly name: string;
    readonly keyPath: string | readonly string[];
    readonly unique: boolean;
    readonly multiEntry: boolean;
  }[];
}

export interface IRawStoreRead extends IStoreShape {
  readonly keys: readonly IDBValidKey[];
  readonly values: readonly unknown[];
}

export function storeShape(store: IDBObjectStore): IStoreShape {
  return {
    name: store.name,
    keyPath: keyPathOf(store.keyPath),
    autoIncrement: store.autoIncrement,
    indexes: Array.from(store.indexNames).map((name) => {
      const index = store.index(name);
      return {
        name,
        keyPath: keyPathOf(index.keyPath) as string | readonly string[],
        unique: index.unique,
        multiEntry: index.multiEntry,
      };
    }),
  };
}

/** The transaction is still usable right after this is awaited. */
function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('A storage request failed'));
  });
}

/** Records read at a time; about 60 KB of a battle. */
const READ_BATCH = 100;

/** Hands over a store's records in key order, a few at a time. */
export async function readStoreInBatches(
  store: IDBObjectStore,
  take: (
    keys: readonly IDBValidKey[],
    values: readonly unknown[],
  ) => Promise<void> | void,
): Promise<void> {
  let rest: IDBKeyRange | undefined;
  for (;;) {
    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys(rest, READ_BATCH)),
      requestResult(store.getAll(rest, READ_BATCH)),
    ]);
    await take(keys, values);
    const last = keys[READ_BATCH - 1];
    if (last === undefined) return;
    rest = IDBKeyRange.lowerBound(last, true);
  }
}

/**
 * Waits for `work` without losing the transaction: one that has no request
 * left ends, so small ones are made until the work is done.
 */
export async function holdOpen<T>(
  store: IDBObjectStore,
  work: Promise<T>,
): Promise<T> {
  let busy = true;
  const settled = () => {
    busy = false;
  };
  work.then(settled, settled);
  while (busy) await requestResult(store.getKey(0));
  return work;
}

/** Settles when the transaction is over, with the reason if it was undone. */
export function transactionEnd(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('The transaction was aborted'));
  });
}

/** Reads every store in ONE readonly transaction (a consistent snapshot). */
export function readAllStores(
  db: IDBDatabase,
): Promise<readonly IRawStoreRead[]> {
  const names = Array.from(db.objectStoreNames);
  if (names.length === 0) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, 'readonly');
    const reads = names.map((name) => {
      const store = transaction.objectStore(name);
      const read = {
        ...storeShape(store),
        keys: [] as IDBValidKey[],
        values: [] as unknown[],
      };
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        read.keys = keys.result;
      };
      const values = store.getAll();
      values.onsuccess = () => {
        read.values = values.result;
      };
      return read;
    });
    transaction.oncomplete = () => resolve(reads);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Read transaction aborted'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Read transaction failed'));
  });
}

export async function countDatabaseRecords(db: IDBDatabase): Promise<number> {
  const names = Array.from(db.objectStoreNames);
  if (names.length === 0) return 0;
  const transaction = db.transaction(names, 'readonly');
  const counts = await Promise.all(
    names.map((name) => requestResult(transaction.objectStore(name).count())),
  );
  return counts.reduce((sum, count) => sum + count, 0);
}
