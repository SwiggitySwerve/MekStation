/**
 * IndexedDB Service
 *
 * Low-level IndexedDB operations for persistent browser storage.
 *
 * @spec openspec/specs/persistence-services/spec.md
 */

import { StorageError } from '@/services/common/errors';
import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';

export const DB_NAME = 'mekstation';
export const DB_VERSION = 5; // Bumped for the legacy combat-state quarantine store

/**
 * Object store names
 */
export const STORES = {
  CUSTOM_UNITS: 'custom-units',
  UNIT_METADATA: 'unit-metadata',
  CUSTOM_FORMULAS: 'custom-formulas',
  PILOTS: 'pilots',
  CAMPAIGN_UNIT_INSTANCES: 'campaign-unit-instances',
  CAMPAIGN_PILOT_INSTANCES: 'campaign-pilot-instances',
  /** T1: legacy session-keyed combat states, kept outside the campaign payload. */
  LEGACY_COMBAT_STATE_QUARANTINE: 'legacy-combat-state-quarantine',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

/**
 * IndexedDB service interface
 */
export interface IIndexedDBService {
  initialize(): Promise<void>;
  put<T>(store: StoreName, key: string, value: T): Promise<void>;
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  delete(store: StoreName, key: string): Promise<void>;
  /** Read, transform and write one key in ONE readwrite transaction. */
  update<T>(
    store: StoreName,
    key: string,
    next: (current: T | undefined) => T,
  ): Promise<void>;
  getAll<T>(store: StoreName): Promise<T[]>;
  clear(store: StoreName): Promise<void>;
  close(): void;
}

/**
 * IndexedDB Service implementation
 */
export class IndexedDBService implements IIndexedDBService {
  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;

  /**
   * Initialize the database
   */
  initialize = async (): Promise<void> => {
    // Return existing promise if initialization is in progress
    if (this.initPromise) {
      return this.initPromise;
    }

    // Return immediately if already initialized
    if (this.db) {
      return;
    }

    this.initPromise = this.openDatabase();
    return this.initPromise;
  };

  private async openDatabase(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => {
        this.initPromise = null;
        reject(
          new StorageError('Failed to open database', {
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Create object stores if they don't exist
        if (!db.objectStoreNames.contains(STORES.CUSTOM_UNITS)) {
          db.createObjectStore(STORES.CUSTOM_UNITS);
        }
        if (!db.objectStoreNames.contains(STORES.UNIT_METADATA)) {
          db.createObjectStore(STORES.UNIT_METADATA);
        }
        if (!db.objectStoreNames.contains(STORES.CUSTOM_FORMULAS)) {
          db.createObjectStore(STORES.CUSTOM_FORMULAS);
        }
        if (!db.objectStoreNames.contains(STORES.PILOTS)) {
          db.createObjectStore(STORES.PILOTS);
        }
        // Campaign instance stores (added in v4)
        if (!db.objectStoreNames.contains(STORES.CAMPAIGN_UNIT_INSTANCES)) {
          db.createObjectStore(STORES.CAMPAIGN_UNIT_INSTANCES);
        }
        if (!db.objectStoreNames.contains(STORES.CAMPAIGN_PILOT_INSTANCES)) {
          db.createObjectStore(STORES.CAMPAIGN_PILOT_INSTANCES);
        }
        // Legacy combat-state quarantine (added in v5)
        if (
          !db.objectStoreNames.contains(STORES.LEGACY_COMBAT_STATE_QUARANTINE)
        ) {
          db.createObjectStore(STORES.LEGACY_COMBAT_STATE_QUARANTINE);
        }
      };
    });
  }

  private ensureDb(): IDBDatabase {
    if (!this.db) {
      throw new StorageError(
        'Database not initialized. Call initialize() first.',
      );
    }
    return this.db;
  }

  /**
   * Store a value by key
   */
  put = async <T>(store: StoreName, key: string, value: T): Promise<void> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.put(value, key);

      request.onerror = () => {
        reject(
          new StorageError(`Failed to store item in ${store}`, {
            key,
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        resolve();
      };
    });
  };

  /**
   * Retrieve a value by key
   */
  get = async <T>(store: StoreName, key: string): Promise<T | undefined> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.get(key);

      request.onerror = () => {
        reject(
          new StorageError(`Failed to retrieve item from ${store}`, {
            key,
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        resolve(request.result as T | undefined);
      };
    });
  };

  /**
   * Read, transform and write one key in a single readwrite transaction, so
   * concurrent read-modify-write callers cannot overwrite each other.
   */
  update = async <T>(
    store: StoreName,
    key: string,
    next: (current: T | undefined) => T,
  ): Promise<void> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      const fail = (error: DOMException | null): void => {
        reject(
          new StorageError(`Failed to update item in ${store}`, {
            key,
            error: error?.message,
          }),
        );
      };
      const read = objectStore.get(key);
      read.onerror = () => fail(read.error);
      read.onsuccess = () => {
        const write = objectStore.put(next(read.result as T | undefined), key);
        write.onerror = () => fail(write.error);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);
    });
  };

  /**
   * Delete a value by key
   */
  delete = async (store: StoreName, key: string): Promise<void> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.delete(key);

      request.onerror = () => {
        reject(
          new StorageError(`Failed to delete item from ${store}`, {
            key,
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        resolve();
      };
    });
  };

  /**
   * Get all values from a store
   */
  getAll = async <T>(store: StoreName): Promise<T[]> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.getAll();

      request.onerror = () => {
        reject(
          new StorageError(`Failed to retrieve all items from ${store}`, {
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        resolve(request.result as T[]);
      };
    });
  };

  /**
   * Clear all items from a store
   */
  clear = async (store: StoreName): Promise<void> => {
    const db = this.ensureDb();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.clear();

      request.onerror = () => {
        reject(
          new StorageError(`Failed to clear ${store}`, {
            error: request.error?.message,
          }),
        );
      };

      request.onsuccess = () => {
        resolve();
      };
    });
  };

  /**
   * Close the database connection
   */
  close = (): void => {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.initPromise = null;
    }
  };
}

// Singleton instance with lazy initialization
const indexedDBServiceFactory: SingletonFactory<IndexedDBService> =
  createSingleton((): IndexedDBService => new IndexedDBService());

export function getIndexedDBService(): IndexedDBService {
  return indexedDBServiceFactory.get();
}

export function resetIndexedDBService(): void {
  indexedDBServiceFactory.reset();
}

/** @internal Legacy alias */
export function _resetIndexedDBService(): void {
  indexedDBServiceFactory.reset();
}
