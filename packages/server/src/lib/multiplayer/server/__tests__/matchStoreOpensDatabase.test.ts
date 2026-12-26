/**
 * @jest-environment node
 *
 * Next's API graph and the socket runtime each hold their own `SQLiteService`
 * and share the match store. Whichever graph takes the store must open its own
 * database, or the battle starts and then refuses every command.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '../getDefaultMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

const MATCH_ID = 'match-first-request';
const environment = { ...process.env };
let dir: string;

/** A graph that has not touched its database yet. */
function closedDatabase(): void {
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'main.db') });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'match-store-opens-'));
  process.env.MULTIPLAYER_STORE = 'durable';
  process.env.MULTIPLAYER_DB_PATH = path.join(dir, 'matches.db');
  _setCombatJournalAuthorityModeForTests('enabled');
  closedDatabase();
});

afterEach(() => {
  _resetCampaignHostRegistry();
  const store = getDefaultMatchStore();
  if (store instanceof DurableMatchStore) store.close();
  _resetDefaultMatchStore();
  _setCombatJournalAuthorityModeForTests(null);
  resetSQLiteService();
  process.env = { ...environment };
  fs.rmSync(dir, { recursive: true, force: true });
});

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  } as IGameUnit;
}

it('a store made by a copy that never opened the database accepts a command', async () => {
  const store = getDefaultMatchStore();
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'host-player',
    playerIds: ['host-player'],
    sideAssignments: [{ playerId: 'host-player', side: 'player' }],
    status: 'active',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [unit('own', GameSide.Player), unit('foe', GameSide.Opponent)],
  });
  await Promise.resolve();
  await Promise.resolve();
  const before = (await store.getEvents(MATCH_ID, 0)).length;

  const answer = await host.handleIntent({
    kind: 'Intent',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: 'host-player',
    intentId: 'intent-1',
    intent: { kind: 'AdvancePhase' },
  } as unknown as IIntent);

  expect(answer.filter((message) => message.kind === 'Error')).toEqual([]);
  expect((await store.getEvents(MATCH_ID, 0)).length).toBeGreaterThan(before);
});

it.each([
  ['the match store', getDefaultMatchStore],
  ['the campaign registry', getCampaignHostRegistry],
])('opens the database of a copy that finds %s made', (_name, take) => {
  const made = take();
  closedDatabase();

  expect(take()).toBe(made);
  expect(getSQLiteService().isInitialized()).toBe(true);
});

it('closes both databases on exit and leaves no write-ahead log', () => {
  resetSQLiteService();
  const others = new Set(process.listeners('exit'));
  closedDatabase();
  getDefaultMatchStore();
  expect(fs.readdirSync(dir)).toContain('matches.db-wal');

  for (const listener of process.listeners('exit'))
    if (!others.has(listener)) listener.call(process, 0);

  expect(fs.readdirSync(dir).sort()).toEqual(['main.db', 'matches.db']);
});

it('leaves the database closed while matches are kept in memory', () => {
  process.env.MULTIPLAYER_STORE = 'memory';
  getDefaultMatchStore();
  expect(getSQLiteService().isInitialized()).toBe(false);
});
