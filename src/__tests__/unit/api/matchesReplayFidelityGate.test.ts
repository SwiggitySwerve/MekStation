/**
 * Row 2.1.7 (D-8 reader side): `GET /api/matches/[id]` refuses a stored
 * log stamped above the requester's declared reader maximum, before any
 * log leaves the server. A page that declares nothing is a pre-#3549 page
 * and can fold only version 1, the same rule as an absent
 * `SessionJoin.replayFidelityReaderMaxVersion`.
 *
 * Every other answer must stay byte-identical to the stored report.
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import postMatches from '@/pages/api/matches';
import getMatchesById from '@/pages/api/matches/[id]';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_RELOAD_REASON } from '@/types/gameplay/ReplayFidelityVersion';
import {
  POST_BATTLE_REPORT_VERSION,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

interface MockResponse {
  statusCode: number;
  body: unknown;
}

function mockReqRes(
  method: string,
  query: Record<string, unknown>,
  body?: unknown,
) {
  const result: MockResponse = { statusCode: 0, body: undefined };
  const req = { method, query, body };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      result.body = payload;
      return this;
    },
    setHeader() {
      return this;
    },
  };
  return { req: req as never, res: res as never, result };
}

function gameCreated(stamp: Record<string, unknown>) {
  return {
    id: 'evt-0',
    gameId: 'g',
    sequence: 0,
    timestamp: '2026-12-11T00:00:00.000Z',
    type: 'game_created',
    turn: 0,
    phase: 'initiative',
    side: GameSide.Player,
    payload: {
      ...stamp,
      config: {
        mapRadius: 7,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [],
    },
  };
}

const turnStarted = {
  id: 'evt-1',
  gameId: 'g',
  sequence: 1,
  timestamp: '2026-12-11T00:00:01.000Z',
  type: 'turn_started',
  turn: 1,
  phase: 'initiative',
  side: GameSide.Player,
  payload: {},
};

/** Store a report through the real POST and return the exact stored JSON. */
async function store(
  matchId: string,
  stamp: Record<string, unknown>,
): Promise<string> {
  const report = {
    version: POST_BATTLE_REPORT_VERSION,
    matchId,
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 3,
    units: [],
    mvpUnitId: null,
    log: [gameCreated(stamp), turnStarted],
  } as unknown as IPostBattleReport;
  const post = mockReqRes('POST', {}, report);
  await postMatches(post.req, post.res);
  expect(post.result.statusCode).toBe(201);
  return JSON.stringify(report);
}

async function get(query: Record<string, unknown>): Promise<MockResponse> {
  const call = mockReqRes('GET', query);
  await getMatchesById(call.req, call.res);
  return call.result;
}

let tempDir: string;
let originalPath: string | undefined;

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'matches-fidelity-gate-'));
  originalPath = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = join(tempDir, 'test.db');
  try {
    getSQLiteService().close();
  } catch {
    // never initialized
  }
  getSQLiteService().initialize();
});

afterAll(() => {
  try {
    getSQLiteService().close();
  } catch {
    // ignore
  }
  rmSync(tempDir, { recursive: true, force: true });
  if (originalPath !== undefined) process.env.DATABASE_PATH = originalPath;
  else delete process.env.DATABASE_PATH;
});

describe('GET /api/matches/[id] replay-fidelity reader gate (row 2.1.7)', () => {
  it('a stale page (no reader max) gets 409 with the reload reason and no log for a v2 log', async () => {
    await store('fid-v2', { replayFidelityVersion: 2 });
    const result = await get({ id: 'fid-v2' });
    expect(result.statusCode).toBe(409);
    expect(result.body).toEqual({ error: REPLAY_FIDELITY_RELOAD_REASON });
    expect(JSON.stringify(result.body)).not.toContain('game_created');
  });

  it('a reader max of 2 gets the v2 report byte-identical to the stored one', async () => {
    const stored = await store('fid-v2-max2', { replayFidelityVersion: 2 });
    const result = await get({
      id: 'fid-v2-max2',
      replayFidelityReaderMax: '2',
    });
    expect(result.statusCode).toBe(200);
    expect(JSON.stringify(result.body)).toBe(stored);
  });

  it.each([
    ['no reader max', {}],
    ['reader max 2', { replayFidelityReaderMax: '2' }],
  ])(
    'an unstamped v1 log with %s is served byte-identical',
    async (_label, extra) => {
      const stored = await store('fid-v1', {});
      const result = await get({ id: 'fid-v1', ...extra });
      expect(result.statusCode).toBe(200);
      expect(JSON.stringify(result.body)).toBe(stored);
    },
  );

  it('a v3 log with reader max 2 gets 409 and no log', async () => {
    await store('fid-v3', { replayFidelityVersion: 3 });
    const result = await get({ id: 'fid-v3', replayFidelityReaderMax: '2' });
    expect(result.statusCode).toBe(409);
    expect(result.body).toEqual({ error: REPLAY_FIDELITY_RELOAD_REASON });
  });

  it('a v3 log with reader max 3 is served', async () => {
    const stored = await store('fid-v3-max3', { replayFidelityVersion: 3 });
    const result = await get({
      id: 'fid-v3-max3',
      replayFidelityReaderMax: '3',
    });
    expect(result.statusCode).toBe(200);
    expect(JSON.stringify(result.body)).toBe(stored);
  });

  it('withholds a v4 report from reader 3 and delivers it unchanged to reader 4', async () => {
    const id = 'fid-v4';
    const stored = await store(id, {
      replayFidelityVersion: 4,
      turnSequence: 'alternating',
    });
    const stale = await get({ id, replayFidelityReaderMax: '3' });
    expect(stale.statusCode).toBe(409);
    expect(stale.body).toEqual({ error: REPLAY_FIDELITY_RELOAD_REASON });
    const current = await get({ id, replayFidelityReaderMax: '4' });
    expect(current.statusCode).toBe(200);
    expect(JSON.stringify(current.body)).toBe(stored);
  });

  it.each(['abc', '0', '-2', '2.5', ''])(
    'an invalid reader max %j is treated as 1',
    async (value) => {
      await store('fid-v2-invalid', { replayFidelityVersion: 2 });
      const result = await get({
        id: 'fid-v2-invalid',
        replayFidelityReaderMax: value,
      });
      expect(result.statusCode).toBe(409);
      expect(result.body).toEqual({ error: REPLAY_FIDELITY_RELOAD_REASON });
    },
  );

  it('a repeated reader max is invalid and treated as 1', async () => {
    await store('fid-v2-repeated', { replayFidelityVersion: 2 });
    const result = await get({
      id: 'fid-v2-repeated',
      replayFidelityReaderMax: ['2', '2'],
    });
    expect(result.statusCode).toBe(409);
  });

  it('keeps the existing 404 for a missing match', async () => {
    const result = await get({ id: 'fid-missing' });
    expect(result.statusCode).toBe(404);
    expect(result.body).toEqual({ error: 'not found' });
  });
});
