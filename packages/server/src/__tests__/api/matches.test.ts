/**
 * /api/matches API route smoke tests.
 *
 * Per `add-victory-and-post-battle-summary` tasks 4.5 + 6.x (design D4 / D10):
 * unversioned and unknown-version reports are refused on write and on read.
 * A successful reload is tested in matchesReplayFidelityGate.test.ts.
 *
 * The tests exercise the route handlers directly via mocked
 * `NextApiRequest`/`NextApiResponse` so we don't spin up the full
 * Next.js dev server. We DO use a real in-memory SQLite database
 * (the same `better-sqlite3` instance the production code uses) so
 * the migration actually runs.
 */

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

import matchesHandler from '@/pages/api/matches';
import getMatchesById from '@/pages/api/matches/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameSide, type IGameConfig } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import {
  POST_BATTLE_REPORT_VERSION,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

import { mockReqRes } from './nextApiMocks';

// =============================================================================
// Test harness — minimal req/res mocks
// =============================================================================

function makeReport(matchId: string): IPostBattleReport {
  return {
    version: POST_BATTLE_REPORT_VERSION,
    matchId,
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 10,
    units: [],
    mvpUnitId: null,
    log: [],
  };
}

// =============================================================================
// Setup
// =============================================================================

beforeAll(() => {
  // Its own database: the default one is a file every test process shares.
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterAll(() => {
  resetSQLiteService();
});

// =============================================================================
// Tests
// =============================================================================

describe('POST /api/matches', () => {
  it('rejects an unversioned report with 400 + "unversioned report" body', async () => {
    // Spec scenario: "Unversioned report rejected on read" — same
    // gate is enforced on the write side too so we don't store a
    // blob the read endpoint would reject.
    const report = makeReport('m-bad-no-version');
    delete (report as any).version;
    const { req, res, result } = mockReqRes({ method: 'POST', body: report });
    await matchesHandler(req, res);
    expect(result.statusCode).toBe(400);
    expect(result.body).toEqual({ error: 'unversioned report' });
  });

  it('rejects an unknown-version report with 400 + descriptive error', async () => {
    const report = makeReport('m-bad-version');
    (report as any).version = 99;
    const { req, res, result } = mockReqRes({ method: 'POST', body: report });
    await matchesHandler(req, res);
    expect(result.statusCode).toBe(400);
    expect(result.body).toEqual({
      error: `unsupported report version 99, this build supports ${POST_BATTLE_REPORT_VERSION}`,
    });
  });

  it.each(['demo', 'sandbox'])(
    'refuses the %s battle, which is never saved',
    async (id) => {
      const { req, res, result } = mockReqRes({
        method: 'POST',
        body: makeReport(id),
      });
      await matchesHandler(req, res);
      expect(result.statusCode).toBe(400);
      expect(
        getSQLiteService()
          .getDatabase()
          .prepare('SELECT id FROM match_logs WHERE id = ?')
          .get(id),
      ).toBeUndefined();
    },
  );

  it('stores a battle on a hexagon, and none on a long or wide map', async () => {
    const stored = async (id: string, size: Partial<IGameConfig>) => {
      const { events } = createGameSession(
        {
          mapRadius: 17,
          turnLimit: 10,
          victoryConditions: ['destruction'],
          optionalRules: [],
          ...size,
        },
        [],
      );
      const { req, res, result } = mockReqRes({
        method: 'POST',
        body: { ...makeReport(id), log: events },
      });
      await matchesHandler(req, res);
      const row = getSQLiteService()
        .getDatabase()
        .prepare('SELECT id FROM match_logs WHERE id = ?')
        .get(id);
      return { status: result.statusCode, body: result.body, row };
    };
    expect(await stored('m-hexagon', {})).toMatchObject({
      status: 201,
      row: { id: 'm-hexagon' },
    });
    const refused = {
      status: 400,
      body: { error: SANDBOX_ONLY },
      row: undefined,
    };
    for (const [mapRadius, mapHalfWidth] of [
      [19, 11],
      [10, 20],
      [23, 16],
      [12, 30],
    ])
      expect(
        await stored(`m-${mapRadius}-${mapHalfWidth}`, {
          mapRadius,
          mapHalfWidth,
        }),
      ).toEqual(refused);
  });

  it('rejects methods other than GET and POST with 405', async () => {
    const { req, res, result } = mockReqRes({ method: 'PUT' });
    await matchesHandler(req, res);
    expect(result.statusCode).toBe(405);
    expect(result.headers.Allow).toBe('GET, POST');
  });
});

describe('GET /api/matches', () => {
  it('returns at most 50 summaries, newest first, without payloads', async () => {
    const db = getSQLiteService().getDatabase();
    db.prepare('DELETE FROM match_logs').run();
    const insert = db.prepare(
      `INSERT INTO match_logs
         (id, version, winner, reason, turn_count, payload, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (let i = 1; i <= 51; i += 1) {
      insert.run(`m-list-${i}`, 1, 'player', 'destruction', i, '{}', i);
    }

    const { req, res, result } = mockReqRes({ method: 'GET' });
    await matchesHandler(req, res);

    expect(result.statusCode).toBe(200);
    const { matches } = result.body as { matches: unknown[] };
    expect(matches).toHaveLength(50);
    expect(matches[0]).toEqual({
      id: 'm-list-51',
      version: 1,
      winner: 'player',
      reason: 'destruction',
      turnCount: 51,
      createdAt: 51,
    });
  });
});

describe('GET /api/matches/[id]', () => {
  // Spec scenarios verbatim: the second row is a payload at version 99.
  it.each([
    [
      '"unversioned report" body for stored payload missing version',
      'm-unversioned',
      0,
      {},
      'unversioned report',
    ],
    [
      'version-mismatch error for stored payload at version 99',
      'm-v99',
      99,
      { version: 99 },
      `unsupported report version 99, this build supports ${POST_BATTLE_REPORT_VERSION}`,
    ],
  ])(
    'returns 400 with %s',
    async (_label, matchId, column, versionField, error) => {
      // Injected into SQLite directly, past the POST-side gate.
      const db = getSQLiteService().getDatabase();
      db.prepare(
        `INSERT OR REPLACE INTO match_logs
           (id, version, winner, reason, turn_count, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        matchId,
        column,
        'player',
        'destruction',
        5,
        JSON.stringify({
          ...versionField,
          matchId,
          winner: 'player',
          reason: 'destruction',
          turnCount: 5,
          units: [],
          mvpUnitId: null,
          log: [],
        }),
        Date.now(),
      );

      const { req, res, result } = mockReqRes({
        method: 'GET',
        query: { id: matchId },
      });
      await getMatchesById(req, res);
      expect(result.statusCode).toBe(400);
      expect(result.body).toEqual({ error });
    },
  );

  it('rejects non-GET methods with 405', async () => {
    const { req, res, result } = mockReqRes({
      method: 'POST',
      query: { id: 'whatever' },
    });
    await getMatchesById(req, res);
    expect(result.statusCode).toBe(405);
    expect(result.headers.Allow).toBe('GET');
  });
});
