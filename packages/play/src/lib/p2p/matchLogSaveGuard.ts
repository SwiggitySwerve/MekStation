/**
 * Lets a save depend on the one before it without the page.
 *
 * A save is committed at once, so the next one is already with the database
 * when the page hears that the first was refused, or never hears it because it
 * was closed. The database has to stop the second itself, and the only thing it
 * checks by itself is that a new key is free. So every save has a mark there
 * before it starts, and removes it in the transaction that stores its events. A
 * mark that is still there means that the save failed, and a save that follows
 * adds that mark to its own transaction, which then fails too.
 *
 * That transaction also sets the mark of the page's next save, so only the
 * first save needs one more. A transaction more for each would keep a closing
 * page's last saves waiting longer, and more of them would be lost. That first
 * mark can fail alone, and then stops nothing, so what follows on the first
 * save is not sent until the page knows that its mark is there.
 *
 * The marks are rows of the event store without an event: they have to change
 * together with the events. They belong to no match, so no match log has them.
 */
import { MATCH_LOG_STORES } from './matchLogStorageSchema';

/** The key of a mark: a name of its own, and when it was made. */
export type SaveMark = readonly [name: string, madeAt: number];

/** What a save does with the marks, together with storing its events. */
export interface ISaveMarks {
  /** Its own, there since before it started; removed. */
  readonly mark: SaveMark;
  /** Of the saves that it follows; must be gone. */
  readonly after: readonly SaveMark[];
  /** For the page's next save; set. */
  readonly next: SaveMark;
}

const PREFIX = 'saving:';
/** This page. Not from `generateUUID`: that names a battle's events. */
const PAGE = crypto.getRandomValues(new Uint32Array(4)).join('-');
let marksMade = 0;
/** A day. An older mark is of a page that was closed, or that lets it lie. */
const LEFT_BEHIND_MS = 86_400_000;

/** A save that this one follows was not stored, so neither is this one. */
export class EarlierSaveFailedError extends Error {}

const row = ([matchId, sequence]: SaveMark) => ({ matchId, sequence });

export function newSaveMark(): SaveMark {
  marksMade += 1;
  return [`${PREFIX}${PAGE}:${marksMade}`, Date.now()];
}

/** Whether a key of the event store is of a mark, and so not of an event. */
export function isSaveMark(key: unknown): boolean {
  return Array.isArray(key) && String(key[0]).startsWith(PREFIX);
}

/** Whether it will be long before another page takes the mark for an old one. */
export function isFreshMark([, madeAt]: SaveMark): boolean {
  return Date.now() - madeAt < LEFT_BEHIND_MS / 2;
}

/** Also tells whether it is there, for a disk that stores the save but not it. */
export function setSaveMark(
  db: IDBDatabase,
): readonly [mark: SaveMark, isSet: Promise<boolean>] {
  const mark = newSaveMark();
  const transaction = db.transaction(
    MATCH_LOG_STORES.MATCH_EVENTS,
    'readwrite',
  );
  const isSet = new Promise<boolean>((resolve) => {
    transaction.oncomplete = () => resolve(true);
    transaction.onabort = () => resolve(false);
  });
  transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS).put(row(mark));
  transaction.commit();
  return [mark, isSet];
}

/** Makes the save's transaction fail unless the saves before it were stored. */
export function changeSaveMarks(
  eventStore: IDBObjectStore,
  { mark, after, next }: ISaveMarks,
  refuse: (error: Error) => void,
): void {
  for (const earlier of after) {
    eventStore.add(row(earlier)).onerror = () =>
      refuse(new EarlierSaveFailedError());
    eventStore.delete([...earlier]);
  }
  eventStore.delete([...mark]);
  eventStore.put(row(next));
}

export function removeSaveMarks(
  db: IDBDatabase,
  marks: readonly SaveMark[],
): void {
  const transaction = db.transaction(
    MATCH_LOG_STORES.MATCH_EVENTS,
    'readwrite',
  );
  const eventStore = transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS);
  for (const mark of marks) eventStore.delete([...mark]);
}

/** Removes the marks that no save will use. */
export function removeOldSaveMarks(db: IDBDatabase): void {
  const request = db
    .transaction(MATCH_LOG_STORES.MATCH_EVENTS, 'readonly')
    .objectStore(MATCH_LOG_STORES.MATCH_EVENTS)
    .getAllKeys(IDBKeyRange.bound([PREFIX], [`${PREFIX}\uffff`]));
  request.onsuccess = () => {
    const marks = request.result as unknown as SaveMark[];
    const old = marks.filter(([, at]) => at < Date.now() - LEFT_BEHIND_MS);
    if (old.length > 0) removeSaveMarks(db, old);
  };
}
