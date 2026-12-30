/** @jest-environment node */
import type { NextApiHandler } from 'next';

import {
  POST_BATTLE_REPORT_VERSION,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

import { mockReqRes } from './nextApiMocks';

// `isolateModulesAsync` runs every import of a route at once, as the packaged
// server does on the first request, so an unused import counts too.
jest.mock('@/services/forces/ForceRepository.helpers.server', () => {
  throw new Error('A match log request loaded force calculations');
});

async function withRoutes(
  run: (routes: {
    db: ReturnType<
      typeof import('@/services/persistence/SQLiteService').getSQLiteService
    >;
    list: NextApiHandler;
    read: NextApiHandler;
  }) => Promise<void>,
): Promise<void> {
  await jest.isolateModulesAsync(async () => {
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    const db = getSQLiteService({ path: ':memory:' });
    try {
      const { default: list } = await import('@/pages/api/matches');
      const { default: read } = await import('@/pages/api/matches/[id]');
      await run({ db, list, read });
    } finally {
      resetSQLiteService();
    }
  });
}

async function answer(
  handler: NextApiHandler,
  parts: Parameters<typeof mockReqRes>[0] = {},
) {
  const { req, res, result } = mockReqRes(parts);
  await handler(req, res);
  return [result.statusCode, result.body];
}

it('lists, saves and reads a match without loading force calculations', async () => {
  const report: IPostBattleReport = {
    version: POST_BATTLE_REPORT_VERSION,
    matchId: 'first-match',
    winner: 'draw',
    reason: 'turn_limit',
    turnCount: 3,
    units: [],
    mvpUnitId: null,
    log: [],
  };
  await withRoutes(async ({ db, list, read }) => {
    expect(db.isInitialized()).toBe(false);
    expect(await answer(list)).toEqual([200, { matches: [] }]);
    expect(db.isInitialized()).toBe(true);
    expect(await answer(list, { method: 'POST', body: report })).toEqual([
      201,
      { matchId: report.matchId },
    ]);
    expect(await answer(read, { query: { id: report.matchId } })).toEqual([
      200,
      report,
    ]);
  });
});

it('reports a database that cannot open before it checks the request', async () => {
  await withRoutes(async ({ db, list, read }) => {
    jest.spyOn(db, 'initialize').mockImplementation(() => {
      throw new Error('Cannot open the match log');
    });
    const failure = [500, { error: 'Cannot open the match log' }];
    expect(await answer(list, { method: 'PUT' })).toEqual(failure);
    expect(await answer(read, { method: 'PUT' })).toEqual(failure);
  });
});

it.each([[undefined], [''], [['a', 'b']]])(
  'refuses the match id %j before it checks the method',
  async (id) => {
    await withRoutes(async ({ read }) => {
      expect(await answer(read, { method: 'PUT', query: { id } })).toEqual([
        400,
        { error: 'missing or invalid match id' },
      ]);
    });
  },
);
