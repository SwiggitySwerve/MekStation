/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { startWithoutMatchServer } from '../soloStart';

let dir: string;
let store: DurableMatchStore;
const environment = { ...process.env };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-start-'));
  process.env.MULTIPLAYER_DB_PATH = path.join(dir, 'matches.db');
  process.env.MULTIPLAYER_STORE = 'durable';
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'main.db') });
  store = new DurableMatchStore();
  _setDefaultMatchStoreForTests(store);
});

afterEach(() => {
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  store.close();
  resetSQLiteService();
  process.env = { ...environment };
  fs.rmSync(dir, { recursive: true, force: true });
});

const running: IMatchMeta = {
  matchId: 'm',
  hostPlayerId: 'p1',
  playerIds: ['p1'],
  sideAssignments: [{ playerId: 'p1', side: 'player' }],
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  config: { mapRadius: 8, turnLimit: 20 },
};

it('opens the main database, and a later sweep leaves the matches begun since', async () => {
  await expect(startWithoutMatchServer()).resolves.toBe(true);
  expect(getSQLiteService().isInitialized()).toBe(true);

  await store.createMatch(running);
  const read = jest.spyOn(store, 'listActiveMatches');
  await expect(bootstrapMultiplayerServer()).resolves.toEqual({
    recovered: 0,
    failed: 0,
  });
  expect(read).not.toHaveBeenCalled();
});

it('leaves the sweep to the match server when a match waits', async () => {
  await store.createMatch(running);
  await expect(startWithoutMatchServer()).resolves.toBe(false);

  const read = jest.spyOn(store, 'listActiveMatches');
  await bootstrapMultiplayerServer();
  expect(read).toHaveBeenCalledTimes(1);
});
