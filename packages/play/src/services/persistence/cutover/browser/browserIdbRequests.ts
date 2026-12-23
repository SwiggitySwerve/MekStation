/**
 * Promise wrappers over raw IndexedDB requests for the rehearsal. They take
 * an explicit IDBFactory and never touch the global one.
 * @spec openspec/specs/campaign-persistence/spec.md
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

export function keyPathOf(
  keyPath: string | string[] | null,
): string | readonly string[] | null {
  if (keyPath === null || typeof keyPath === 'string') return keyPath;
  return [...keyPath];
}

export interface IRawStoreRead {
  readonly name: string;
  readonly keyPath: string | readonly string[] | null;
  readonly autoIncrement: boolean;
  readonly indexes: readonly {
    readonly name: string;
    readonly keyPath: string | readonly string[];
    readonly unique: boolean;
    readonly multiEntry: boolean;
  }[];
  readonly keys: readonly IDBValidKey[];
  readonly values: readonly unknown[];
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
        name,
        keyPath: keyPathOf(store.keyPath),
        autoIncrement: store.autoIncrement,
        indexes: Array.from(store.indexNames).map((indexName) => {
          const index = store.index(indexName);
          return {
            name: indexName,
            keyPath: keyPathOf(index.keyPath) as string | readonly string[],
            unique: index.unique,
            multiEntry: index.multiEntry,
          };
        }),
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
