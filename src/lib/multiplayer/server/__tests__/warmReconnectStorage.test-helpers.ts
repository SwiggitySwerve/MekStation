/**
 * Temporary SQLite files for the warm-reconnect suite. Not a test file.
 *
 * Each case owns one directory under the OS temp root holding the match
 * store (`matches.db`) and the event-history journal (`journal.db`).
 * `reopen` closes both files and opens them again, so a later read sees
 * only what reached disk. `remove` refuses any directory that is not a
 * direct child of the temp root carrying this suite's prefix.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { DurableMatchStore } from '../DurableMatchStore';
import { matchStreamRef } from '../history/GmCombatRewindPreview';

const DIR_PREFIX = 'mekstation-warm-reconnect-';

export interface IWarmReconnectFiles {
  readonly dir: string;
  readonly store: () => DurableMatchStore;
  /** Close both databases and open them again from disk. */
  readonly reopen: () => DurableMatchStore;
  /** Close both databases and delete the directory. */
  readonly remove: () => Promise<void>;
}

function openJournal(dir: string): void {
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
}

export async function createWarmReconnectFiles(): Promise<IWarmReconnectFiles> {
  const dir = await mkdtemp(path.join(tmpdir(), DIR_PREFIX));
  openJournal(dir);
  let store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  const close = (): void => {
    store.close();
    resetSQLiteService();
  };
  return {
    dir,
    store: () => store,
    reopen: () => {
      close();
      openJournal(dir);
      store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
      return store;
    },
    remove: async () => {
      close();
      const actual = await realpath(dir);
      if (
        path.dirname(actual) !== (await realpath(tmpdir())) ||
        !path.basename(actual).startsWith(DIR_PREFIX)
      )
        throw new Error(`Refusing to remove unexpected directory ${actual}`);
      await rm(actual, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

/** Effective revision of the match stream in the open journal. */
export function journalRevision(matchId: string): number {
  const db = getSQLiteService().getDatabase();
  return readEffectiveStreamHead(
    db,
    new SQLiteEventHistoryBranchStore(db),
    matchStreamRef(matchId),
  ).revision;
}
