import type { IPendingOutcomePublication } from '@/engine/combatOutcomeJournal';

import { outcomePublicationKey } from './matchLogOutcomeJournal';
import {
  MATCH_LOG_STORES,
  OUTCOME_PUBLICATION_KEY_PATH,
  MatchLogStorageError,
  MatchLogStorageUnavailableError,
  type IMatchEventRecord,
  type IMatchLogFlushInfo,
  type IMatchMetadataRecord,
  type IMatchMetadataUpsert,
  type MatchLogStoreName,
} from './matchLogStorageSchema';

export interface IPendingEventWrite {
  readonly record: IMatchEventRecord;
  readonly outcomePublication?: IPendingOutcomePublication;
  readonly resolve: (record: IMatchEventRecord) => void;
  readonly reject: (error: Error) => void;
}

export function migrateMatchLogDatabase(
  db: IDBDatabase,
  transaction: IDBTransaction | null,
): void {
  const eventStore = ensureObjectStore(
    db,
    transaction,
    MATCH_LOG_STORES.MATCH_EVENTS,
    {
      keyPath: ['matchId', 'sequence'],
    },
  );
  ensureIndex(eventStore, 'byMatchId', 'matchId');
  ensureIndex(eventStore, 'bySavedAt', 'savedAt');

  const matchStore = ensureObjectStore(
    db,
    transaction,
    MATCH_LOG_STORES.MATCHES,
    {
      keyPath: 'matchId',
    },
  );
  ensureIndex(matchStore, 'byStatus', 'status');
  ensureIndex(matchStore, 'byLastActivity', 'lastActivity');
  ensureObjectStore(db, transaction, MATCH_LOG_STORES.OUTCOME_PUBLICATIONS, {
    keyPath: [...OUTCOME_PUBLICATION_KEY_PATH],
  });
}

/**
 * Writes a batch of events, with the outcome publication of a terminal event
 * in the same transaction, and the matches' last activity in a second one.
 *
 * Without such a publication the events need no answer, so their transaction is
 * committed at once. Left to commit by itself it waits until every answer has
 * reached the page, and a page that closes before then loses the whole batch.
 */
export function persistBatchInTransaction(
  db: IDBDatabase,
  batch: readonly IPendingEventWrite[],
  onFlushTransaction?: (info: IMatchLogFlushInfo) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const terminal = batch.some((write) => write.outcomePublication);
    const transaction = db.transaction(
      [
        MATCH_LOG_STORES.MATCH_EVENTS,
        ...(terminal ? [MATCH_LOG_STORES.OUTCOME_PUBLICATIONS] : []),
      ],
      'readwrite',
    );
    const matches = db.transaction(MATCH_LOG_STORES.MATCHES, 'readwrite');
    const eventStore = transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
    const matchStore = matches.objectStore(MATCH_LOG_STORES.MATCHES);
    const latestSavedAtByMatch = new Map<string, string>();

    try {
      for (const write of batch) {
        const pending = write.outcomePublication;
        const previousTerminal =
          pending !== undefined
            ? eventStore.get([write.record.matchId, write.record.sequence])
            : null;
        eventStore.put(write.record);
        if (previousTerminal && pending) {
          previousTerminal.onsuccess = () => {
            const previous = previousTerminal.result as
              | IMatchEventRecord
              | undefined;
            // Replaying a historical terminal must not turn an absent receipt into pending delivery.
            if (previous?.event.id === write.record.event.id) return;
            const publications = transaction.objectStore(
              MATCH_LOG_STORES.OUTCOME_PUBLICATIONS,
            );
            const existing = publications.get(outcomePublicationKey(pending));
            existing.onsuccess = () => {
              if (existing.result === undefined) publications.put(pending);
            };
          };
        }
        const current = latestSavedAtByMatch.get(write.record.matchId);
        if (!current || write.record.savedAt > current) {
          latestSavedAtByMatch.set(write.record.matchId, write.record.savedAt);
        }
      }

      for (const [matchId, lastActivity] of Array.from(
        latestSavedAtByMatch.entries(),
      )) {
        const request = matchStore.get(matchId);
        request.onsuccess = () => {
          const existing = request.result as IMatchMetadataRecord | undefined;
          matchStore.put(
            mergeMatchMetadata(
              existing,
              {
                matchId,
              },
              lastActivity,
            ),
          );
        };
      }

      onFlushTransaction?.({
        recordCount: batch.length,
        matchIds: Array.from(latestSavedAtByMatch.keys()),
      });
      if (!terminal) transaction.commit();
    } catch (error) {
      transaction.abort();
      matches.abort();
      reject(toStorageError('Failed to persist match event batch', error));
      return;
    }

    Promise.all([stored(transaction), stored(matches)]).then(
      () => resolve(),
      reject,
    );
  });
}

/** Resolves when the event transaction is stored, rejects when it is not. */
function stored(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(
        toStorageError('Match event transaction failed', transaction.error),
      );
    transaction.onabort = () =>
      reject(
        toStorageError('Match event transaction aborted', transaction.error),
      );
  });
}

export function mergeMatchMetadata(
  existing: IMatchMetadataRecord | undefined,
  patch: IMatchMetadataUpsert,
  lastActivity: string,
): IMatchMetadataRecord {
  const assignedCatalogUnits =
    existing?.assignedCatalogUnits ?? patch.assignedCatalogUnits;
  const watched = existing?.watched ?? patch.watched;
  return {
    ...(watched && { watched }),
    ...(assignedCatalogUnits === undefined ? {} : { assignedCatalogUnits }),
    matchId: patch.matchId,
    hostPeerId:
      patch.hostPeerId === undefined
        ? (existing?.hostPeerId ?? null)
        : patch.hostPeerId,
    guestPeerId:
      patch.guestPeerId === undefined
        ? (existing?.guestPeerId ?? null)
        : patch.guestPeerId,
    status: patch.status ?? existing?.status ?? 'active',
    lastActivity,
  };
}

export function matchSequenceRange(matchId: string): IDBKeyRange {
  return IDBKeyRange.bound(
    [matchId, Number.NEGATIVE_INFINITY],
    [matchId, Number.POSITIVE_INFINITY],
  );
}

export function deleteEventsForMatchInDatabase(
  db: IDBDatabase,
  matchId: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(
      MATCH_LOG_STORES.MATCH_EVENTS,
      'readwrite',
    );
    transaction
      .objectStore(MATCH_LOG_STORES.MATCH_EVENTS)
      .delete(matchSequenceRange(matchId));

    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(
        toStorageError('Failed to delete match events', transaction.error),
      );
    };
    transaction.onabort = () => {
      reject(toStorageError('Match events delete aborted', transaction.error));
    };
  });
}

export function requestToPromise<T>(
  request: IDBRequest<T>,
  errorMessage: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(toStorageError(errorMessage, request.error));
    };
  });
}

export function toStorageError(message: string, cause: unknown): Error {
  if (cause instanceof MatchLogStorageUnavailableError) {
    return cause;
  }
  if (cause instanceof MatchLogStorageError) {
    return cause;
  }
  return new MatchLogStorageError(message, cause);
}

function ensureObjectStore(
  db: IDBDatabase,
  transaction: IDBTransaction | null,
  storeName: MatchLogStoreName,
  options: IDBObjectStoreParameters,
): IDBObjectStore {
  if (!db.objectStoreNames.contains(storeName)) {
    return db.createObjectStore(storeName, options);
  }
  if (!transaction) {
    throw new MatchLogStorageError(
      `Cannot migrate existing object store without an upgrade transaction: ${storeName}`,
    );
  }
  return transaction.objectStore(storeName);
}

function ensureIndex(
  store: IDBObjectStore,
  indexName: string,
  keyPath: string,
): void {
  if (!store.indexNames.contains(indexName)) {
    store.createIndex(indexName, keyPath);
  }
}
