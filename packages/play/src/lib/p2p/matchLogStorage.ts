/**
 * Match log storage
 *
 * P2P-specific IndexedDB wrapper for locally persisted game event logs.
 * Kept separate from the generic IndexedDBService so match-log schema
 * upgrades do not force unrelated app stores through a version bump.
 */

import type {
  IOutcomePublicationRecord,
  IPendingOutcomePublication,
} from '@/engine/combatOutcomeJournal';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';

import {
  acknowledgeOutcomePublicationInDatabase,
  readOutcomePublication,
  validateOutcomePublicationIntent,
} from './matchLogOutcomeJournal';
import {
  deleteEventsForMatchInDatabase,
  matchSequenceRange,
  mergeMatchMetadata,
  migrateMatchLogDatabase,
  persistBatchInTransaction,
  requestToPromise,
  toStorageError,
  type IPendingEventWrite,
} from './matchLogStorage.helpers';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
  MatchLogStorageError,
  MatchLogStorageUnavailableError,
  type IMatchEventRecord,
  type IMatchLogFlushInfo,
  type IMatchLogStorageOptions,
  type IMatchMetadataRecord,
  type IMatchMetadataUpsert,
} from './matchLogStorageSchema';

export {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
  MatchLogStorageError,
  MatchLogStorageUnavailableError,
  type IMatchEventRecord,
  type IMatchLogFlushInfo,
  type IMatchLogStorageOptions,
  type IMatchMetadataRecord,
  type IMatchMetadataUpsert,
  type MatchLogStatus,
  type MatchLogStoreName,
} from './matchLogStorageSchema';

export class MatchLogStorage {
  private readonly dbName: string;
  private readonly dbVersion: number;
  private readonly indexedDBOverride?: IDBFactory;
  private readonly now: () => string;
  private readonly scheduleFlush: (callback: () => void) => void;
  private readonly onFlushTransaction?: (info: IMatchLogFlushInfo) => void;

  private db: IDBDatabase | null = null;
  private openPromise: Promise<IDBDatabase> | null = null;
  private pendingEventWrites: IPendingEventWrite[] = [];
  private flushScheduled = false;
  /** The newest running write. */
  private flushPromise: Promise<void> | null = null;
  /** The write that waits for the database to open; null once it has begun. */
  private openingFlush: Promise<void> | null = null;

  constructor(options: IMatchLogStorageOptions = {}) {
    this.dbName = options.dbName ?? MATCH_LOG_DB_NAME;
    this.dbVersion = options.dbVersion ?? MATCH_LOG_DB_VERSION;
    this.indexedDBOverride = options.indexedDB;
    this.now = options.now ?? (() => new Date().toISOString());
    // A microtask, not a frame: a hidden or closing page draws none. It still
    // runs after the current task's appends, so they share one transaction.
    this.scheduleFlush =
      options.scheduleFrame ?? ((callback) => queueMicrotask(callback));
    this.onFlushTransaction = options.onFlushTransaction;
  }

  initialize = async (): Promise<void> => {
    await this.openDatabase();
  };

  close = (): void => {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.openPromise = null;
  };

  appendEvent = (
    matchId: string,
    event: IGameEvent,
    outcomePublication?: IPendingOutcomePublication,
  ): Promise<IMatchEventRecord> => {
    const record: IMatchEventRecord = {
      matchId,
      sequence: event.sequence,
      event: prepareEventForSerialization(event, 'match-log-idb'),
      savedAt: this.now(),
    };

    const promise = new Promise<IMatchEventRecord>((resolve, reject) => {
      const pending =
        outcomePublication === undefined
          ? undefined
          : validateOutcomePublicationIntent(
              matchId,
              event,
              outcomePublication,
            );
      this.pendingEventWrites.push({
        record,
        outcomePublication: pending,
        resolve,
        reject,
      });
      this.schedulePendingFlush();
    });
    return promise;
  };

  /**
   * Writes what is queued. Resolves when that is stored; with an empty queue,
   * when the last running write is.
   *
   * With the database open the transaction starts at once, also beside a
   * running one: IndexedDB runs transactions on the same stores one after the
   * other, in the order they were made. So events keep their order, and a page
   * that closes during a write does not still hold them in memory. Until the
   * database is open they stay queued, and then share one transaction.
   */
  flushPendingWrites = async (): Promise<void> => {
    if (this.pendingEventWrites.length === 0) {
      return this.flushPromise ?? Promise.resolve();
    }

    this.flushScheduled = false;
    if (this.openingFlush) return this.openingFlush;
    if (this.db) return this.track(this.persistQueue(this.db));
    this.openingFlush = this.track(this.persistQueueOnceOpen());
    return this.openingFlush;
  };

  getEventsForMatch = async (matchId: string): Promise<IGameEvent[]> => {
    const records = await this.getEventRecordsForMatch(matchId);
    return records.map((record) => record.event);
  };

  getEventRecordsForMatch = async (
    matchId: string,
  ): Promise<IMatchEventRecord[]> => {
    const db = await this.openDatabase();

    return new Promise<IMatchEventRecord[]>((resolve, reject) => {
      const transaction = db.transaction(
        MATCH_LOG_STORES.MATCH_EVENTS,
        'readonly',
      );
      const store = transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
      const records: IMatchEventRecord[] = [];
      const request = store.openCursor(matchSequenceRange(matchId));

      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          return;
        }
        records.push(cursor.value as IMatchEventRecord);
        cursor.continue();
      };

      transaction.oncomplete = () => {
        resolve(records);
      };
      transaction.onerror = () => {
        reject(
          toStorageError('Failed to read match events', transaction.error),
        );
      };
      transaction.onabort = () => {
        reject(toStorageError('Match events read aborted', transaction.error));
      };
    });
  };

  deleteEventsForMatch = async (matchId: string): Promise<void> => {
    const db = await this.openDatabase();
    await deleteEventsForMatchInDatabase(db, matchId);
  };

  getLastSequence = async (matchId: string): Promise<number | null> => {
    const db = await this.openDatabase();

    return new Promise<number | null>((resolve, reject) => {
      const transaction = db.transaction(
        MATCH_LOG_STORES.MATCH_EVENTS,
        'readonly',
      );
      const store = transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
      const request = store.openCursor(matchSequenceRange(matchId), 'prev');
      let lastSequence: number | null = null;

      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          return;
        }
        lastSequence = (cursor.value as IMatchEventRecord).sequence;
      };

      transaction.oncomplete = () => {
        resolve(lastSequence);
      };
      transaction.onerror = () => {
        reject(
          toStorageError(
            'Failed to read last match sequence',
            transaction.error,
          ),
        );
      };
      transaction.onabort = () => {
        reject(
          toStorageError('Last match sequence read aborted', transaction.error),
        );
      };
    });
  };

  upsertMatchMetadata = async (
    metadata: IMatchMetadataUpsert,
  ): Promise<IMatchMetadataRecord> => {
    const db = await this.openDatabase();
    const lastActivity = metadata.lastActivity ?? this.now();

    return new Promise<IMatchMetadataRecord>((resolve, reject) => {
      const transaction = db.transaction(MATCH_LOG_STORES.MATCHES, 'readwrite');
      const store = transaction.objectStore(MATCH_LOG_STORES.MATCHES);
      const request = store.get(metadata.matchId);
      let saved: IMatchMetadataRecord | null = null;

      request.onsuccess = () => {
        const existing = request.result as IMatchMetadataRecord | undefined;
        saved = mergeMatchMetadata(existing, metadata, lastActivity);
        store.put(saved);
      };

      transaction.oncomplete = () => {
        if (!saved) {
          reject(new MatchLogStorageError('Match metadata was not saved'));
          return;
        }
        resolve(saved);
      };
      transaction.onerror = () => {
        reject(
          toStorageError('Failed to upsert match metadata', transaction.error),
        );
      };
      transaction.onabort = () => {
        reject(
          toStorageError('Match metadata upsert aborted', transaction.error),
        );
      };
    });
  };

  getMatchMetadata = async (
    matchId: string,
  ): Promise<IMatchMetadataRecord | undefined> => {
    const db = await this.openDatabase();
    const result = await requestToPromise(
      db
        .transaction(MATCH_LOG_STORES.MATCHES, 'readonly')
        .objectStore(MATCH_LOG_STORES.MATCHES)
        .get(matchId),
      'Failed to read match metadata',
    );
    return result as IMatchMetadataRecord | undefined;
  };

  markMatchCompleted = async (
    matchId: string,
    completedAt = this.now(),
  ): Promise<IMatchMetadataRecord> => {
    return this.upsertMatchMetadata({
      matchId,
      status: 'completed',
      lastActivity: completedAt,
    });
  };

  getOutcomePublication = async (
    matchId: string,
    terminalEventId: string,
  ): Promise<IOutcomePublicationRecord | undefined> =>
    readOutcomePublication(await this.openDatabase(), matchId, terminalEventId);

  acknowledgeOutcomePublication = async (
    matchId: string,
    terminalEventId: string,
  ): Promise<void> => {
    await this.flushPendingWrites();
    await acknowledgeOutcomePublicationInDatabase(
      await this.openDatabase(),
      matchId,
      terminalEventId,
      this.now(),
    );
  };

  /** Keeps `flush` as the newest running write until it ends. */
  private track(flush: Promise<void>): Promise<void> {
    const tracked = flush.finally(() => {
      if (this.flushPromise === tracked) this.flushPromise = null;
    });
    this.flushPromise = tracked;
    return tracked;
  }

  /** Opens the database, then writes everything queued by that time. */
  private async persistQueueOnceOpen(): Promise<void> {
    let db: IDBDatabase;
    try {
      db = await this.openDatabase();
    } catch (error) {
      this.openingFlush = null;
      throw this.rejectWrites(this.pendingEventWrites.splice(0), error);
    }
    this.openingFlush = null;
    await this.persistQueue(db);
  }

  /** Empties the queue into a transaction made before this first waits. */
  private async persistQueue(db: IDBDatabase): Promise<void> {
    const batch = this.pendingEventWrites.splice(0);
    if (batch.length === 0) return;
    try {
      await persistBatchInTransaction(db, batch, this.onFlushTransaction);
    } catch (error) {
      throw this.rejectWrites(batch, error);
    }
    for (const write of batch) write.resolve(write.record);
  }

  private rejectWrites(batch: IPendingEventWrite[], error: unknown): Error {
    const storageError = toStorageError(
      'Failed to persist match events',
      error,
    );
    for (const write of batch) write.reject(storageError);
    return storageError;
  }

  /**
   * Schedules one flush of the queue. While a write waits for the database to
   * open this does nothing: that write takes the whole queue with it.
   */
  private schedulePendingFlush(): void {
    if (this.flushScheduled || this.openingFlush) {
      return;
    }

    this.flushScheduled = true;
    this.scheduleFlush(() => {
      void this.flushPendingWrites().catch(() => undefined);
    });
  }

  private async openDatabase(): Promise<IDBDatabase> {
    if (this.db) {
      return this.db;
    }
    if (this.openPromise) {
      return this.openPromise;
    }

    const indexedDBFactory = this.getIndexedDBFactory();
    if (!indexedDBFactory) {
      return Promise.reject(new MatchLogStorageUnavailableError());
    }

    this.openPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDBFactory.open(this.dbName, this.dbVersion);

      request.onupgradeneeded = () => {
        migrateMatchLogDatabase(request.result, request.transaction);
      };

      request.onsuccess = () => {
        this.db = request.result;
        this.db.onversionchange = () => {
          this.close();
        };
        resolve(this.db);
      };

      request.onerror = () => {
        this.openPromise = null;
        reject(
          toStorageError('Failed to open match log database', request.error),
        );
      };

      request.onblocked = () => {
        reject(new MatchLogStorageError('Match log database upgrade blocked'));
      };
    });

    return this.openPromise;
  }

  private getIndexedDBFactory(): IDBFactory | null {
    if (this.indexedDBOverride) {
      return this.indexedDBOverride;
    }
    if (typeof globalThis === 'undefined') {
      return null;
    }
    return globalThis.indexedDB ?? null;
  }
}

export { migrateMatchLogDatabase } from './matchLogStorage.helpers';
export { persistMatchEvent } from '@/engine/InteractiveSession.host';

const defaultMatchLogStorage = new MatchLogStorage();

export const matchLogStorage = defaultMatchLogStorage;

export function flushMatchLogWrites(): Promise<void> {
  return defaultMatchLogStorage.flushPendingWrites();
}

export function getEventsForMatch(matchId: string): Promise<IGameEvent[]> {
  return defaultMatchLogStorage.getEventsForMatch(matchId);
}

export function getLastSequence(matchId: string): Promise<number | null> {
  return defaultMatchLogStorage.getLastSequence(matchId);
}

export function upsertMatchMetadata(
  metadata: IMatchMetadataUpsert,
): Promise<IMatchMetadataRecord> {
  return defaultMatchLogStorage.upsertMatchMetadata(metadata);
}

export function getMatchMetadata(
  matchId: string,
): Promise<IMatchMetadataRecord | undefined> {
  return defaultMatchLogStorage.getMatchMetadata(matchId);
}

export function markMatchCompleted(
  matchId: string,
  completedAt?: string,
): Promise<IMatchMetadataRecord> {
  return defaultMatchLogStorage.markMatchCompleted(matchId, completedAt);
}
