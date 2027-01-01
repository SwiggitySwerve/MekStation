/**
 * The order of a page's saves: each is stored only if the saves of the same
 * match before it are, also when the page is closed before it hears of them
 * (see `matchLogSaveGuard.ts`).
 */
import {
  EarlierSaveFailedError,
  isFreshMark,
  newSaveMark,
  removeSaveMarks,
  setSaveMark,
  type SaveMark,
} from './matchLogSaveGuard';
import {
  persistBatch,
  type IPendingEventWrite,
} from './matchLogStorage.helpers';
import {
  MatchLogTakenError,
  type IMatchLogStorageOptions,
} from './matchLogStorageSchema';

interface ISave {
  readonly db: IDBDatabase;
  readonly matchIds: ReadonlySet<string>;
  readonly mark: SaveMark;
  readonly next: SaveMark;
  /** The saves that it follows, and those that they follow. */
  readonly before: readonly ISave[];
  /** Ends when it is stored, and fails when it is not. */
  readonly stored: Promise<void>;
  /** Until this ends, its mark does not yet stop a save that follows it. */
  readonly unguarded?: Promise<unknown>;
  isStored?: true;
  error?: unknown;
}

export class MatchSaves {
  /**
   * The saves that still run. One that was refused stays until its match is
   * read again: whatever this page adds follows on it.
   */
  private readonly saves = new Set<ISave>();
  /** The page's newest save; no other has taken its `next` yet. */
  private newest: ISave | undefined;
  /** The mark for the page's first save, known to be there. */
  private first:
    | { readonly db: IDBDatabase; readonly mark: SaveMark }
    | undefined;

  /**
   * The page is about to get the stored events again, so its saves follow on
   * those. One that still runs may yet be refused, so this waits for it first.
   */
  async readAgain(matchId: string): Promise<void> {
    const ofMatch = () =>
      Array.from(this.saves).filter((save) => save.matchIds.has(matchId));
    for (let running = ofMatch(); running.length > 0; running = ofMatch()) {
      await Promise.allSettled(running.map((save) => save.stored));
      for (const save of running) this.saves.delete(save);
    }
  }

  /**
   * Has the mark there before the page's first save, so that the saves right
   * after that one need not wait for it. Without it they do.
   */
  async prepare(db: IDBDatabase): Promise<void> {
    if (this.newest?.db === db || this.first?.db === db) return;
    try {
      const [mark, isSet] = setSaveMark(db);
      if (await isSet) this.first = { db, mark };
    } catch {
      // The connection is closed; the next save opens another.
    }
  }

  /**
   * Makes its transactions before it first waits, but for the saves that come
   * before the page knows of its first mark.
   */
  async persist(
    db: IDBDatabase,
    batch: readonly IPendingEventWrite[],
    afterLoss: boolean,
    onFlushTransaction?: IMatchLogStorageOptions['onFlushTransaction'],
  ): Promise<void> {
    const matchIds = new Set(batch.map(({ record }) => record.matchId));
    const before = this.savesBefore(matchIds);
    throwEarlierFailure(before);

    const taken = this.takeNextMark(db, before);
    const [mark, isSet] = taken ? [taken] : setSaveMark(db);
    const next = newSaveMark();
    const persist = () => {
      // One that failed while this waited has taken its mark away again.
      throwEarlierFailure(before);
      return persistAfter(before, (after) =>
        persistBatch(
          db,
          batch,
          { afterLoss, marks: { mark, after, next } },
          onFlushTransaction,
        ),
      );
    };
    const unguarded = before.flatMap((save) => save.unguarded ?? []);
    const stored =
      unguarded.length > 0 ? Promise.all(unguarded).then(persist) : persist();
    // Without its mark only its end tells whether another save may follow.
    if (isSet) unguarded.push(isSet.then((set) => (set ? undefined : stored)));
    const save: ISave = {
      db,
      matchIds,
      mark,
      next,
      before,
      stored,
      ...(unguarded.length > 0 && { unguarded: Promise.all(unguarded) }),
    };
    // Its failure is that of `stored`, which the page hears below.
    save.unguarded?.catch(() => undefined);
    this.saves.add(save);
    this.newest = save;
    try {
      await stored;
      save.isStored = true;
      this.saves.delete(save);
    } catch (error) {
      save.error = error;
      if (!(error instanceof MatchLogTakenError)) this.saves.delete(save);
      try {
        removeSaveMarks(db, [mark]);
      } catch {
        // The connection is closed. The mark is removed once it is old.
      }
      throw error;
    }
  }

  /** The mark already there, or that the newest save sets, if this one can
   * count on it. */
  private takeNextMark(
    db: IDBDatabase,
    before: readonly ISave[],
  ): SaveMark | undefined {
    const { newest, first } = this;
    this.first = undefined;
    if (first?.db === db && isFreshMark(first.mark)) return first.mark;
    if (newest?.db !== db || !isFreshMark(newest.next)) return undefined;
    // While that save still runs it may fail, and then its `next` is not there.
    // Only a save that follows it fails with it.
    if (!newest.isStored && !before.includes(newest)) return undefined;
    return newest.next;
  }

  private savesBefore(matchIds: ReadonlySet<string>): readonly ISave[] {
    const before = new Set<ISave>();
    this.saves.forEach((save) => {
      if (!Array.from(matchIds).some((id) => save.matchIds.has(id))) return;
      for (const earlier of save.before)
        if (!earlier.isStored) before.add(earlier);
      before.add(save);
    });
    return Array.from(before);
  }
}

function throwEarlierFailure(before: readonly ISave[]): void {
  const failed = before.find((save) => save.error);
  if (failed) throw failed.error;
}

async function persistAfter(
  before: readonly ISave[],
  persist: (after: readonly SaveMark[]) => Promise<void>,
): Promise<void> {
  try {
    await persist(before.map((save) => save.mark));
  } catch (error) {
    if (!(error instanceof EarlierSaveFailedError)) throw error;
    // Fails as the earlier save did. If that was stored at its second try,
    // because the log had the same events already, this one can be too.
    for (const save of before) await save.stored;
    await persist([]);
  }
}
