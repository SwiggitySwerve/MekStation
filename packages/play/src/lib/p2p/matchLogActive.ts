/** Finds the matches that are not over without reading their whole logs. */
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import {
  matchSequenceRange,
  requestToPromise,
  toStorageError,
} from './matchLogStorage.helpers';
import {
  MATCH_LOG_STORES,
  type IMatchEventRecord,
} from './matchLogStorageSchema';

export interface IActiveMatch {
  readonly matchId: string;
  readonly lastActivity: string;
}

const FAILED = 'Failed to list active matches';

/** Reads keys only: a match's record can hold whole unit designs. */
export async function readActiveMatches(
  db: IDBDatabase,
): Promise<readonly IActiveMatch[]> {
  const store = db
    .transaction(MATCH_LOG_STORES.MATCHES, 'readonly')
    .objectStore(MATCH_LOG_STORES.MATCHES);
  const active = requestToPromise(
    store.index('byStatus').getAllKeys('active'),
    FAILED,
  );
  const lastActivity = new Map<IDBValidKey, string>();
  const request = store.index('byLastActivity').openKeyCursor(null, 'prev');
  const read = new Promise<void>((resolve, reject) => {
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      lastActivity.set(cursor.primaryKey, String(cursor.key));
      cursor.continue();
    };
    request.onerror = () => reject(toStorageError(FAILED, request.error));
  });
  const [keys] = await Promise.all([active, read]);
  const ids = new Set(keys);
  return Array.from(lastActivity)
    .filter(([matchId]) => ids.has(matchId))
    .map(([matchId, played]) => ({
      matchId: String(matchId),
      lastActivity: played,
    }));
}

export async function readFirstAndLastEvent(
  db: IDBDatabase,
  matchId: string,
): Promise<readonly [IGameEvent, IGameEvent] | null> {
  const store = db
    .transaction(MATCH_LOG_STORES.MATCH_EVENTS, 'readonly')
    .objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
  const [first, last] = await Promise.all(
    (['next', 'prev'] as const).map((direction) =>
      requestToPromise(
        store.openCursor(matchSequenceRange(matchId), direction),
        'Failed to read the first and last match event',
      ),
    ),
  );
  return first && last
    ? [
        (first.value as IMatchEventRecord).event,
        (last.value as IMatchEventRecord).event,
      ]
    : null;
}
