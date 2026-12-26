/**
 * Export Data leaves out a battle that hides something and still runs, on
 * databases the real stores wrote: the events lie in the match database and
 * again in the journal of the main one.
 */
import Database from 'better-sqlite3';
import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import closedRecords from '@/pages/api/multiplayer/closed-records';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { exportUserData } from '../../../../../desktop/services/local/dataExport';
import { stageImport } from '../../../../../desktop/services/local/dataImport';
import {
  planSwap,
  STAGING_DIR,
  swapIn,
} from '../../../../../desktop/services/local/dataSwap';
import { DEFAULT_DESKTOP_SETTINGS } from '../../../../../desktop/types/BaseTypes';

const AT = '2026-12-25T00:00:00.000Z';
const HIDDEN = 'hidden-running';
let root: string;
let store: DurableMatchStore;

const mainFile = () => path.join(root, 'data', 'mekstation.db');
const matchFile = () => path.join(root, 'matches', 'multiplayer-matches.db');

function open() {
  getSQLiteService({ path: mainFile() }).initialize();
  store = new DurableMatchStore({
    path: matchFile(),
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  _setDefaultMatchStoreForTests(store);
}

function shut() {
  store.close();
  _resetDefaultMatchStore();
  resetSQLiteService();
}

const turn = (matchId: string, sequence: number) => ({
  commandId: `${matchId}-${sequence}`,
  actorId: 'p1',
  expectedRevision: sequence,
  events: [
    {
      id: `${matchId}-e${sequence}`,
      gameId: matchId,
      sequence,
      type: GameEventType.PhaseChanged,
      timestamp: AT,
      turn: 1,
      phase: GamePhase.Movement,
      payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
    } as unknown as IGameEvent,
  ],
  expectedPostStateDigest: `digest-${sequence}`,
});

async function battle(
  matchId: string,
  fogOfWar: boolean,
  status: IMatchMeta['status'],
) {
  await store.createMatch({
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5, fogOfWar },
  });
  await store.appendCommandBatch(matchId, turn(matchId, 0));
  if (status === 'completed') await store.closeMatch(matchId);
}

async function hiddenMatches(): Promise<readonly string[]> {
  const { req, res } = createMocks({ method: 'GET' });
  await closedRecords(req as never, res as never);
  return (res._getJSONData() as { matchIds: string[] }).matchIds;
}

async function exportTo(file: string, options: object) {
  const browserDataFile = path.join(root, 'page.json');
  await writeFile(browserDataFile, '{}');
  return exportUserData(
    {
      appVersion: '1.0.0',
      browserDataFile,
      databases: { main: mainFile(), matches: matchFile(), olderMatches: [] },
      settings: DEFAULT_DESKTOP_SETTINGS,
      userDataPath: root,
    },
    file,
    options,
  );
}

/** What the import of `file` puts in place of this computer's data. */
async function importHere(file: string) {
  shut();
  await stageImport(file, path.join(root, STAGING_DIR), {
    versionRefusal: async () => null,
  });
  await swapIn(root, {
    state: 'apply',
    items: await planSwap(root),
    previous: `previous-${path.basename(file)}`,
    backup: '',
  });
  open();
}

/** Every stored value of the two databases, as text. */
function everything(): readonly string[] {
  return [mainFile(), matchFile()].map((file) => {
    const db = new Database(file, { readonly: true });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .pluck()
      .all() as string[];
    const rows = tables.map((name) =>
      db.prepare(`SELECT * FROM "${name}"`).all(),
    );
    const broken = db.pragma('foreign_key_check');
    db.close();
    expect(broken).toEqual([]);
    return JSON.stringify(rows);
  });
}

const listed = async () =>
  (await store.listMatches()).map(({ matchId }) => matchId).sort();

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'hidden-export-'));
  await mkdir(path.join(root, 'data'));
  open();
  await battle(HIDDEN, true, 'active');
  await battle('hidden-over', true, 'completed');
  await battle('open-running', false, 'active');
});
afterEach(() => {
  shut();
  rmSync(root, { recursive: true, force: true });
});

it('leaves the running hidden battle out, and the import still plays on', async () => {
  expect(await hiddenMatches()).toEqual([HIDDEN]);
  for (const stored of everything()) expect(stored).toContain(HIDDEN);
  const file = path.join(path.dirname(root), `${path.basename(root)}.zip`);
  const live = everything();
  const { leftOut } = await exportTo(file, {
    hiddenMatches: await hiddenMatches(),
  });
  expect(leftOut).toContain(
    'Battles with hidden information that are not over yet',
  );
  // The player's own data still has it all.
  expect(everything()).toEqual(live);

  await importHere(file);
  rmSync(file);
  for (const stored of everything()) expect(stored).not.toContain(HIDDEN);
  expect(await listed()).toEqual(['hidden-over', 'open-running']);
  const added = await store.appendCommandBatch(
    'open-running',
    turn('open-running', 1),
  );
  expect(added.kind).toBe('committed');
  const db = getSQLiteService().getDatabase();
  const journal = new SQLiteEventJournal(db);
  const events = await journal.readStream({
    streamType: 'match',
    streamId: 'open-running',
    branchId: MATCH_BASELINE_BRANCH_ID,
    afterRevision: 0,
    limit: 10,
  });
  expect(events).toHaveLength(2);
  // The journal still refuses to forget.
  expect(() => db.exec('DELETE FROM event_journal_events')).toThrow(
    /immutable/,
  );
});

it('keeps it in the backup an import makes, which brings it back', async () => {
  const backup = path.join(root, 'before-import.zip');
  await exportTo(backup, { ownBackup: true });
  await importHere(backup);
  expect(await listed()).toContain(HIDDEN);
  for (const stored of everything()) expect(stored).toContain(HIDDEN);
});
