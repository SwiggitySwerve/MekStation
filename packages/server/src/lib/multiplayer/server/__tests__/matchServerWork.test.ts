/**
 * The server listens before its start-up sweep only when the sweep would find
 * nothing but running battles. Each row leaves one thing for the sweep.
 *
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';
import { STALE_LOBBY_AGE_MS } from '../matchDatabaseFile';
import { readMatchServerWork } from '../matchServerWork';
import { matchWithSpectators } from './spectatorSeats.test-helpers';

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

const first = () => readMatchServerWork(main).first;
const later = () =>
  Array.from(readMatchServerWork(main).later, ([matchId, { names }]) => [
    matchId,
    names,
  ]);

const event = (type: GameEventType, payload: object) =>
  ({
    id: `e-${type}`,
    gameId: 'm',
    sequence: 0,
    timestamp: now(),
    type,
    turn: 1,
    phase: 'initiative',
    payload,
  }) as unknown as IGameEvent;

const ended = event(GameEventType.GameEnded, {
  winner: 'player',
  reason: 'destruction',
});

/** A move of match `m` as the store keeps it until it is sent. */
const storeMove = (store: DurableMatchStore): void => {
  store.getDatabase().exec(
    `INSERT INTO mp_match_outbox
       (match_id, sequence, command_id, event_json, created_at)
     VALUES ('m', 0, 'c', '{}', 'x')`,
  );
};

const week = () =>
  new Date(Date.now() - STALE_LOBBY_AGE_MS - 1000).toISOString();

it('has none without a match database, and makes no file', () => {
  expect(first()).toBe(false);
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
  expect(first()).toBe(false);
});

it.each<[string, (store: DurableMatchStore) => Promise<unknown> | void]>([
  [
    'a running match whose ending is stored',
    async (store) => {
      await store.createMatch(meta({ status: 'active' }));
      await store.appendEvent('m', ended);
    },
  ],
  [
    'a running match whose outcome is stored',
    async (store) => {
      await store.createMatch(meta({ status: 'active' }));
      store.getDatabase().exec(
        `INSERT INTO mp_combat_outcome_outbox
           (match_id, outcome_id, outcome_version, outcome_json, created_at)
         VALUES ('m', 'o', 1, '{}', 'x')`,
      );
    },
  ],
  [
    'a running match with a move that was stored but not sent',
    async (store) => {
      await store.createMatch(meta({ status: 'active' }));
      storeMove(store);
    },
  ],
  [
    'a running match with a watcher the last run left',
    (store) => store.createMatch(matchWithSpectators('m', 1)),
  ],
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
  expect(first()).toBe(true);
});

it('puts off running battles alone, and names what each is fought for', async () => {
  await saved(async (store) => {
    await store.createMatch(meta({ status: 'active' }));
    await store.appendEvent(
      'm',
      event(GameEventType.TurnStarted, { _type: 'turn_started' }),
    );
    await store.createMatch(
      meta({
        matchId: 'mission',
        status: 'active',
        coopMission: {
          sessionId: 's',
          campaignId: 'c',
        } as IMatchMeta['coopMission'],
      }),
    );
    // Any session of the campaign would answer for it, not only the battle's.
    for (const [matchId, campaignId] of [
      ['s', 'c'],
      ['s-second', 'c'],
      ['s-other', 'another'],
    ])
      await store.createMatch(
        meta({
          matchId,
          coopCampaign: { campaignId } as IMatchMeta['coopCampaign'],
        }),
      );
    // Older versions closed sessions that can still be opened.
    await store.closeMatch('s-second');
    // Asking for a finished mission can open its session. This one's is not
    // stored: the sweep would look its campaign up, and `main` has none.
    await store.createMatch(
      meta({
        matchId: 'fought',
        coopMission: {
          sessionId: 's-gone',
          campaignId: 'c',
        } as IMatchMeta['coopMission'],
      }),
    );
    await store.closeMatch('fought');
    for (const matchId of ['s-second', 'fought'])
      store.replayMarks.markSaved(matchId);
  });
  expect(first()).toBe(false);
  expect(later()).toEqual([
    ['m', ['m']],
    ['mission', ['mission', 's', 'c', 's-second', 'fought']],
  ]);
});

it.each<[string, (store: DurableMatchStore) => Promise<unknown> | void]>([
  ['may have ended', (store) => store.appendEvent('m', ended)],
  ['has a move that was not sent', storeMove],
])('puts off a battle that can wait although another %s', async (_, write) => {
  await saved(async (store) => {
    await store.createMatch(meta({ matchId: 'goes-on', status: 'active' }));
    await store.createMatch(meta({ status: 'active' }));
    await write(store);
  });
  expect(first()).toBe(true);
  expect(later()).toEqual([['goes-on', ['goes-on']]]);
});

it('puts off a battle whose moves were all sent', async () => {
  await saved(async (store) => {
    await store.createMatch(meta({ status: 'active' }));
    storeMove(store);
    await store.markPublicationsPublished('m', [0]);
  });
  expect(first()).toBe(false);
  expect(later()).toEqual([['m', ['m']]]);
});

it('puts off no battle of a campaign that has another to do first', async () => {
  const mission = (matchId: string, campaignId: string) => ({
    matchId,
    coopMission: {
      sessionId: `s-${matchId}`,
      campaignId,
    } as IMatchMeta['coopMission'],
  });
  await saved(async (store) => {
    await store.createMatch(meta({ ...mission('a', 'c'), status: 'active' }));
    await store.createMatch({
      ...matchWithSpectators('b', 1),
      ...mission('b', 'c'),
    });
    await store.createMatch(meta({ ...mission('d', 'e'), status: 'active' }));
  });
  expect(first()).toBe(true);
  // The later battle's session would answer for the campaign of both.
  expect(later()).toEqual([['d', ['d', 's-d', 'e']]]);
});

it('keeps the battles in stored order after the clock was set back', async () => {
  await saved(async (store) => {
    for (const [matchId, createdAt] of [
      ['a', '2026-01-02T00:00:00.000Z'],
      ['b', '2026-01-01T00:00:00.000Z'],
    ])
      await store.createMatch(meta({ matchId, createdAt, status: 'active' }));
  });
  expect(later().map(([matchId]) => matchId)).toEqual(['a', 'b']);
});

it('puts off nothing in a database it cannot read whole', async () => {
  await saved(async (store) => {
    await store.createMatch(meta({ status: 'active' }));
    store.getDatabase().exec('DROP TABLE mp_match_replays');
  });
  expect(first()).toBe(true);
  expect(later()).toEqual([]);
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
  expect(first()).toBe(true);
  // While its battle goes on there is nothing to finish.
  await saved((store) => store.createMatch(meta({ status: 'active' })));
  expect(first()).toBe(false);
  main.exec(
    "UPDATE encounters SET status = 'completed', game_session_id = 'm'",
  );
  expect(first()).toBe(false);
});

it('has none when matches are kept in memory', async () => {
  await saved((store) => store.createMatch(meta({ status: 'active' })));
  process.env.MULTIPLAYER_STORE = 'memory';
  expect(first()).toBe(false);
});
