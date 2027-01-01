import type { IPendingOutcomePublication } from '@/engine/combatOutcomeJournal';

import { outcomePublicationKey } from './matchLogOutcomeJournal';
import { changeSaveMarks, type ISaveMarks } from './matchLogSaveGuard';
import {
  MATCH_LOG_STORES,
  OUTCOME_PUBLICATION_KEY_PATH,
  MatchLogStorageError,
  MatchLogStorageUnavailableError,
  MatchLogTakenError,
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
 * Saves a batch. Two tabs can hold the same battle and go on with it in two
 * ways; only the one that is first at a place may save there, or the log would
 * mix two battles. Each event is therefore added to a free place. The database
 * checks that itself, so the page has nothing to read first and the batch can
 * still be committed at once. If a place is held, a second transaction compares
 * the events: the same one is written again, another one refuses the batch.
 */
export async function persistBatch(
  db: IDBDatabase,
  batch: readonly IPendingEventWrite[],
  options: IPersistOptions,
  onFlushTransaction?: (info: IMatchLogFlushInfo) => void,
): Promise<void> {
  try {
    await persistBatchInTransaction(
      db,
      batch,
      options,
      false,
      onFlushTransaction,
    );
  } catch (error) {
    if (!isPlaceHeld(error)) throw error;
    await persistBatchInTransaction(
      db,
      batch,
      options,
      true,
      onFlushTransaction,
    );
  }
}

interface IPersistOptions {
  readonly afterLoss: boolean;
  readonly marks: ISaveMarks;
}

function isPlaceHeld(error: unknown): boolean {
  return (error as Partial<Error> | null)?.name === 'ConstraintError';
}

/**
 * Writes a batch of events, with the outcome publication of a terminal event
 * in the same transaction, and the matches' last activity in a second one.
 *
 * Without such a publication the events need no answer, so their transaction is
 * committed at once. Left to commit by itself it waits until every answer has
 * reached the page, and a page that closes before then loses the whole batch.
 *
 * With `afterLoss` the batch is stored only if it leaves no gap, and then all
 * of it is one transaction that does wait. A battle with a gap would come back
 * wrong or not at all, so its save fails, as it did while the log was closed.
 */
function persistBatchInTransaction(
  db: IDBDatabase,
  batch: readonly IPendingEventWrite[],
  { afterLoss, marks }: IPersistOptions,
  /** A place was held: compare what is there, and write the same event again. */
  compare: boolean,
  onFlushTransaction?: (info: IMatchLogFlushInfo) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const terminal = batch.some((write) => write.outcomePublication);
    const transaction = db.transaction(
      [
        MATCH_LOG_STORES.MATCH_EVENTS,
        ...(terminal ? [MATCH_LOG_STORES.OUTCOME_PUBLICATIONS] : []),
        ...(afterLoss ? [MATCH_LOG_STORES.MATCHES] : []),
      ],
      'readwrite',
    );
    const matches = afterLoss
      ? transaction
      : db.transaction(MATCH_LOG_STORES.MATCHES, 'readwrite');
    const eventStore = transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
    const matchStore = matches.objectStore(MATCH_LOG_STORES.MATCHES);
    const latestSavedAtByMatch = new Map<string, string>();

    try {
      changeSaveMarks(eventStore, marks, reject);
      if (afterLoss) refuseGap(batch, eventStore, reject);
      for (const write of batch) {
        const pending = write.outcomePublication;
        const previousTerminal =
          pending !== undefined
            ? eventStore.get([write.record.matchId, write.record.sequence])
            : null;
        if (compare) {
          const { matchId, sequence, event } = write.record;
          const held = eventStore.get([matchId, sequence]);
          held.onsuccess = () => {
            if (held.result === undefined || held.result.event.id === event.id)
              eventStore.put(write.record);
            else {
              reject(new MatchLogTakenError(matchId, sequence));
              transaction.abort();
            }
          };
        } else {
          const added = eventStore.add(write.record);
          added.onerror = () => {
            if (isPlaceHeld(added.error)) reject(added.error);
          };
        }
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
      if (!terminal && !afterLoss && !compare) transaction.commit();
    } catch (error) {
      transaction.abort();
      if (matches !== transaction) matches.abort();
      reject(toStorageError('Failed to persist match event batch', error));
      return;
    }

    Promise.all(Array.from(new Set([transaction, matches])).map(stored)).then(
      () => resolve(),
      reject,
    );
  });
}

/** Aborts the batch if the event before its first one of a match is missing. */
function refuseGap(
  batch: readonly IPendingEventWrite[],
  eventStore: IDBObjectStore,
  refuse: (error: Error) => void,
): void {
  const firstByMatch = new Map<string, number>();
  for (const { record } of batch) {
    const first = firstByMatch.get(record.matchId) ?? record.sequence;
    firstByMatch.set(record.matchId, Math.min(first, record.sequence));
  }
  firstByMatch.forEach((first, matchId) => {
    if (first === 0) return;
    const before = eventStore.getKey([matchId, first - 1]);
    before.onsuccess = () => {
      if (before.result !== undefined) return;
      refuse(
        new MatchLogStorageError(
          'Earlier events of this match are no longer stored',
        ),
      );
      eventStore.transaction.abort();
    };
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
  const campaignLaunch = existing?.campaignLaunch ?? patch.campaignLaunch;
  const linkConfirmed = patch.linkConfirmed ?? existing?.linkConfirmed;
  const playedLaunch = existing?.playedLaunch ?? patch.playedLaunch;
  return {
    ...(watched && { watched }),
    ...(campaignLaunch && { campaignLaunch }),
    ...(linkConfirmed !== undefined && { linkConfirmed }),
    ...(playedLaunch && { playedLaunch }),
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
