/**
 * A match database written by a newer build is refused and left as it was.
 * Real SQLite files; the answers are read through the routes a player uses to
 * list, create and join matches, and through the server's start-up recovery.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { MATCH_STORE_USER_VERSION } from '@/lib/multiplayer/server/DurableMatchStore.supersede';
import { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import invite from '@/pages/api/multiplayer/invites/[roomCode]';
import lobbies from '@/pages/api/multiplayer/lobbies';
import matchById from '@/pages/api/multiplayer/matches/[id]';
import spectate from '@/pages/api/multiplayer/matches/[id]/spectate';
import createMatch from '@/pages/api/multiplayer/matches/index';
import { DatabaseNewerThanAppError } from '@/services/persistence/SQLiteService';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: async () => ({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'pk',
    token: {},
  }),
}));

const NEWER = MATCH_STORE_USER_VERSION + 1;

const MESSAGE =
  /saved by a newer version of MekStation[\s\S]*Update MekStation[\s\S]*Nothing was changed/;

function meta(matchId: string): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host'],
    sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
    roomCode: 'ABC234',
  };
}

/** Every file in the folder with its bytes, so a new sidecar also differs. */
function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(
    fs
      .readdirSync(dir)
      .sort()
      .map((name) => [
        name,
        fs.readFileSync(path.join(dir, name)).toString('base64'),
      ]),
  );
}

function userVersion(dbPath: string): number {
  const db = new Database(dbPath);
  try {
    return db.pragma('user_version', { simple: true }) as number;
  } finally {
    db.close();
  }
}

function setUserVersion(dbPath: string, version: number): void {
  const db = new Database(dbPath);
  db.pragma(`user_version = ${version}`);
  db.close();
}

async function seed(dbPath: string): Promise<void> {
  const store = new DurableMatchStore({ path: dbPath });
  await store.createMatch(meta('m-kept'));
  store.close();
}

async function answer(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  request: {
    method: string;
    query?: Record<string, string>;
    body?: unknown;
  },
): Promise<{ status: number; body: { error?: string; code?: string } }> {
  const result = { status: 0, body: {} as { error?: string; code?: string } };
  const res = {
    status(code: number) {
      result.status = code;
      return this;
    },
    json(payload: typeof result.body) {
      result.body = payload;
      return this;
    },
    setHeader() {
      return this;
    },
  } as unknown as NextApiResponse;
  await handler(
    {
      headers: {},
      query: {},
      socket: {},
      ...request,
    } as unknown as NextApiRequest,
    res,
  );
  return result;
}

const config = { mapRadius: 8, turnLimit: 20, fogOfWar: false };

describe('match database newer than the app', () => {
  const environment = { ...process.env };
  let dir: string;
  let dbPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'match-newer-'));
    dbPath = path.join(dir, 'matches.db');
    process.env.MULTIPLAYER_STORE = 'durable';
    process.env.MULTIPLAYER_DB_PATH = dbPath;
    _resetDefaultMatchStore();
    _resetMatchHostRegistry();
  });

  afterEach(() => {
    _resetDefaultMatchStore();
    _resetMatchHostRegistry();
    process.env = { ...environment };
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('refuses a newer file and adds or changes nothing beside it', async () => {
    await seed(dbPath);
    setUserVersion(dbPath, NEWER);
    const before = snapshot(dir);

    expect(() => new DurableMatchStore({ path: dbPath })).toThrow(
      DatabaseNewerThanAppError,
    );
    expect(snapshot(dir)).toEqual(before);
  });

  it('refuses a newer version that is still only in the write-ahead log', async () => {
    await seed(dbPath);
    // Copy the files while a writer holds them: what a crash leaves behind.
    const writer = new Database(dbPath);
    writer.pragma(`user_version = ${NEWER}`);
    const crashed = path.join(dir, 'crashed');
    fs.mkdirSync(crashed);
    for (const suffix of ['', '-wal', '-shm']) {
      fs.copyFileSync(
        `${dbPath}${suffix}`,
        path.join(crashed, `m.db${suffix}`),
      );
    }
    writer.close();
    const files = () => {
      // -shm is SQLite's rebuildable index of the log, not saved data.
      const { 'm.db-shm': shm, ...saved } = snapshot(crashed);
      return { saved, shm: shm !== undefined };
    };
    const before = files();

    expect(
      () => new DurableMatchStore({ path: path.join(crashed, 'm.db') }),
    ).toThrow(MESSAGE);
    expect(files()).toEqual(before);
  });

  it.each([0, 1, 2])(
    'opens a file recording version %i with its matches and stamps it 2',
    async (version) => {
      await seed(dbPath);
      setUserVersion(dbPath, version);

      const store = new DurableMatchStore({ path: dbPath });
      await expect(store.getMatchMeta('m-kept')).resolves.toMatchObject({
        matchId: 'm-kept',
      });
      store.close();
      expect(userVersion(dbPath)).toBe(2);
    },
  );

  it('answers listing, creating and joining with the message', async () => {
    await seed(dbPath);
    setUserVersion(dbPath, NEWER);
    const before = snapshot(dir);
    const mission = {
      config,
      layout: '1v1',
      unitBootstrap: [
        {
          unitId: 'u1',
          side: 'player',
          unitRef: 'atlas-as7-d',
          gunnery: 4,
          piloting: 5,
        },
      ],
      coopCampaign: {
        campaignId: 'c1',
        sessionId: 's1',
        missionId: 'mission1',
        expectedHead: {
          branchId: 'b1',
          revision: 0,
          effectiveGeneration: 1,
        },
        contributions: [{ forceId: 'f1', choice: 'deploy', unitIds: ['u1'] }],
      },
    };

    const answers = [
      await answer(lobbies, { method: 'GET' }),
      await answer(createMatch, {
        method: 'POST',
        body: { config, layout: '1v1' },
      }),
      await answer(createMatch, { method: 'POST', body: mission }),
      await answer(invite, { method: 'GET', query: { roomCode: 'ABC234' } }),
      await answer(matchById, { method: 'GET', query: { id: 'm-kept' } }),
      await answer(spectate, { method: 'POST', query: { id: 'm-kept' } }),
    ];

    for (const { status, body } of answers) {
      expect(status).toBe(503);
      expect(body.error).toMatch(MESSAGE);
      // The mission screen shows `code` in place of `error` when there is one.
      expect(body.code).toBeUndefined();
    }
    expect(snapshot(dir)).toEqual(before);
  });

  it('hands the message to the server start, which logs it and keeps serving', async () => {
    await seed(dbPath);
    setUserVersion(dbPath, NEWER);

    await expect(bootstrapMultiplayerServer()).rejects.toThrow(MESSAGE);
  });
});
