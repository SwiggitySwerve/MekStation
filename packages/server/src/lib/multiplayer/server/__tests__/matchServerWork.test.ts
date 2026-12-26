/**
 * The server starts without the match server only when its start-up sweep would
 * find nothing. Each row leaves one thing for the sweep.
 *
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '../DurableMatchStore';
import { STALE_LOBBY_AGE_MS } from '../matchDatabaseFile';
import { matchServerHasWork } from '../matchServerWork';

let dir: string;
let file: string;
let main: Database.Database;
const environment = { ...process.env };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'match-server-work-'));
  file = path.join(dir, 'matches.db');
  process.env.MULTIPLAYER_DB_PATH = file;
  process.env.MULTIPLAYER_STORE = 'durable';
  main = new Database(':memory:');
});

afterEach(() => {
  process.env = { ...environment };
  main.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const now = () => new Date().toISOString();

function meta(over: Partial<IMatchMeta> = {}): IMatchMeta {
  return {
    matchId: 'm',
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: now(),
    updatedAt: now(),
    config: { mapRadius: 8, turnLimit: 20 },
    ...over,
  };
}

/** A match database the real store wrote and closed. */
async function saved(
  write: (store: DurableMatchStore) => Promise<unknown> | void,
): Promise<void> {
  const store = new DurableMatchStore({ path: file });
  await write(store);
  store.close();
}

const week = () =>
  new Date(Date.now() - STALE_LOBBY_AGE_MS - 1000).toISOString();

it('has none without a match database, and makes no file', () => {
  expect(matchServerHasWork(main)).toBe(false);
  expect(fs.existsSync(file)).toBe(false);
});

it.each<[string, (store: DurableMatchStore) => Promise<unknown> | void]>([
  ['an empty database', () => undefined],
  ['a young lobby', (store) => store.createMatch(meta())],
  [
    'an old co-op campaign session, which is kept',
    (store) =>
      store.createMatch(
        meta({
          updatedAt: week(),
          coopCampaign: { campaignId: 'c' } as IMatchMeta['coopCampaign'],
        }),
      ),
  ],
  [
    'a finished match whose replay is settled',
    async (store) => {
      await store.createMatch(meta({ status: 'active' }));
      await store.closeMatch('m');
      store.replayMarks.markSaved('m');
    },
  ],
])('has none with %s', async (_name, write) => {
  await saved(write);
  expect(matchServerHasWork(main)).toBe(false);
});

it.each<[string, (store: DurableMatchStore) => Promise<unknown> | void]>([
  ['a running match', (store) => store.createMatch(meta({ status: 'active' }))],
  [
    'a lobby a week old',
    (store) => store.createMatch(meta({ updatedAt: week() })),
  ],
  [
    'a finished match whose replay is not settled',
    async (store) => {
      await store.createMatch(meta({ status: 'active' }));
      await store.closeMatch('m');
    },
  ],
  [
    'a database of another version',
    (store) => void store.getDatabase().pragma('user_version = 1'),
  ],
  [
    'a database without its tables',
    (store) => void store.getDatabase().exec('DROP TABLE mp_match_replays'),
  ],
])('has some with %s', async (_name, write) => {
  await saved(write);
  expect(matchServerHasWork(main)).toBe(true);
});

it('has some with a hosted encounter that is not finished', async () => {
  await saved(() => undefined);
  main.exec(`
    CREATE TABLE encounters (id TEXT, status TEXT, game_session_id TEXT);
    CREATE TABLE hosted_encounter_links
      (encounter_id TEXT, match_id TEXT, linked_at TEXT);
    INSERT INTO encounters VALUES ('e', 'launched', NULL);
    INSERT INTO hosted_encounter_links VALUES ('e', 'm', '2026-01-01');
  `);
  expect(matchServerHasWork(main)).toBe(true);
  main.exec(
    "UPDATE encounters SET status = 'completed', game_session_id = 'm'",
  );
  expect(matchServerHasWork(main)).toBe(false);
});

it('has none when matches are kept in memory', async () => {
  await saved((store) => store.createMatch(meta({ status: 'active' })));
  process.env.MULTIPLAYER_STORE = 'memory';
  expect(matchServerHasWork(main)).toBe(false);
});
