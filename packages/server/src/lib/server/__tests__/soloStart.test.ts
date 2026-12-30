/**
 * @jest-environment node
 */
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { getSpectatableMatches } from '@/lib/multiplayer/server/joinableLobbies';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  finishPutOffBattles,
  getMatchHostRegistry,
  recoverPutOffBattle,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { logger } from '@/utils/logger';

import { battlesPutOff, startWithoutMatchServer } from '../soloStart';

let dir: string;
let store: DurableMatchStore;
const environment = { ...process.env };

beforeEach(() => {
  dir = makeTempFolder('solo-start-');
  process.env.MULTIPLAYER_DB_PATH = path.join(dir, 'matches.db');
  process.env.MULTIPLAYER_STORE = 'durable';
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'main.db') });
  store = new DurableMatchStore();
  _setDefaultMatchStoreForTests(store);
});

afterEach(() => {
  jest.restoreAllMocks();
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  store.close();
  resetSQLiteService();
  process.env = { ...environment };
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

it('puts a running battle off, and recovers it once for all who ask', async () => {
  await store.createMatch(running);
  await expect(startWithoutMatchServer()).resolves.toBe(true);
  const read = jest.spyOn(store, 'listActiveMatches');
  await bootstrapMultiplayerServer();
  expect(read).not.toHaveBeenCalled();
  expect(battlesPutOff()).toEqual(['m']);

  const registry = getMatchHostRegistry();
  const [host] = await Promise.all([
    registry.getOrCreate('m'),
    recoverPutOffBattle('m'),
    recoverPutOffBattle('m'),
  ]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(host).not.toBeNull();
  expect(registry.get('m')).toBe(host);
  expect(battlesPutOff()).toEqual([]);
});

it('lists the same battles before and after recovery', async () => {
  await store.createMatch({ ...running, layout: '1v1' });
  await startWithoutMatchServer();
  const { isAttended } = getMatchHostRegistry();
  const list = () =>
    Promise.all(
      ['p1', 'a-stranger'].map((playerId) =>
        getSpectatableMatches(store, { playerId, isAttended }),
      ),
    );
  const before = await list();
  expect(before.map((battles) => battles.length)).toEqual([1, 0]);
  await recoverPutOffBattle('m');
  expect(await list()).toEqual(before);
});

it('reports the battles it put off as the sweep does', async () => {
  await store.createMatch(running);
  await startWithoutMatchServer();
  const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
  await recoverPutOffBattle('m');
  await finishPutOffBattles();
  expect(info).toHaveBeenCalledWith(
    '[mp-boot] recovered 0 active match(es), 1 failed',
  );
});

it('leaves the sweep to the match server when a lobby is stale, without the battle put off', async () => {
  await store.createMatch(running);
  await store.createMatch({ ...running, matchId: 'old', status: 'lobby' });
  await expect(startWithoutMatchServer()).resolves.toBe(false);

  const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
  await bootstrapMultiplayerServer();
  await expect(store.getMatchMeta('old')).rejects.toThrow();
  expect(info).not.toHaveBeenCalledWith(expect.stringContaining('recovered'));
  expect(battlesPutOff()).toEqual(['m']);
});
