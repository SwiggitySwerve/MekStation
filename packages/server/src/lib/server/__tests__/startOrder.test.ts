/**
 * What the server does before it listens, and what it leaves until the first
 * page is answered: the real listener, solo start, databases and recovery.
 *
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { Server as NetServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { MATCH_STORE_USER_VERSION } from '@/lib/multiplayer/server/matchDatabaseFile';
import { _resetMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import * as customServerRuntime from '@/lib/server/customServerRuntime';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';

import { setHomeDoor } from '../homeDoorRegistry';
import * as soloStart from '../soloStart';

const { startMultiplayerHttpServer } = jest.requireActual(
  '../multiplayerHttpServer.js',
);

const HEAD = Math.max(...MIGRATIONS.map(({ version }) => version));
const environment = { ...process.env };
const { listen } = NetServer.prototype;
let server: Server | undefined;

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
  jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
});

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(0)));
  server = undefined;
  setHomeDoor(undefined);
  process.env = { ...environment };
});

/** A packaged server refuses any port but the one it was told. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

describe('before the server listens', () => {
  let dir: string;
  let main: string;
  let matches: string;
  /** What the files hold at the moment the server takes the port. */
  let atListen: ReturnType<typeof look>;

  /** One value out of a database file, read without the server's connection. */
  function read(file: string, sql: string): unknown {
    if (!fs.existsSync(file)) return 'no file';
    const db = new Database(file, { readonly: true });
    try {
      return db.prepare(sql).pluck().get();
    } catch {
      return 'none';
    } finally {
      db.close();
    }
  }
  const look = () => ({
    main: read(main, 'SELECT MAX(version) FROM migrations'),
    match: read(matches, 'PRAGMA user_version'),
    status: read(matches, 'SELECT status FROM mp_matches'),
    refused: jest
      .mocked(console.error)
      .mock.calls.flat()
      .some((part) => (part as Error)?.name === 'DatabaseNewerThanAppError'),
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'start-order-'));
    main = path.join(dir, 'main.db');
    matches = path.join(dir, 'matches.db');
    process.env.MULTIPLAYER_DB_PATH = matches;
    process.env.MULTIPLAYER_STORE = 'durable';
    resetSQLiteService();
    getSQLiteService({ path: main });
  });

  afterEach(() => {
    _resetMatchHostRegistry();
    _resetDefaultMatchStore();
    resetSQLiteService();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function start(): Promise<void> {
    const port = await freePort();
    jest.spyOn(NetServer.prototype, 'listen').mockImplementation(function (
      this: NetServer,
      ...args: unknown[]
    ) {
      atListen = look();
      return listen.apply(this, args as Parameters<typeof listen>);
    });
    const started: Server = await startMultiplayerHttpServer({
      hostname: '127.0.0.1',
      port,
      packaged: false,
      loadSameHostGuard: () => sameHostGuard,
      loadServerRuntime: () => customServerRuntime,
      loadSoloStart: () => soloStart,
      handleRequest: async (_req: unknown, res: ServerResponse) =>
        void res.end('app'),
    });
    server = started;
    if (!started.listening)
      await new Promise((resolve) => started.once('listening', resolve));
  }

  const lobby: IMatchMeta = {
    matchId: 'm',
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    config: { mapRadius: 8, turnLimit: 20 },
  };

  it('creates and migrates the main database', async () => {
    await start();
    expect(atListen).toEqual({
      main: HEAD,
      match: 'no file',
      status: 'no file',
      refused: false,
    });
  });

  it('refuses a main database of a newer version and leaves it as it is', async () => {
    const newer = new Database(main);
    newer.exec('CREATE TABLE migrations (version INTEGER, name, applied_at)');
    newer.exec(`INSERT INTO migrations VALUES (${HEAD + 1}, 'later', 'x')`);
    newer.close();
    await start();
    expect(atListen).toMatchObject({ main: HEAD + 1, refused: true });
    expect(getSQLiteService().isInitialized()).toBe(false);
    expect(read(main, 'SELECT COUNT(*) FROM sqlite_master')).toBe(1);
  });

  it('brings the match database of an older version up to date', async () => {
    new DurableMatchStore().close();
    const older = new Database(matches);
    older.pragma('user_version = 1');
    older.close();
    await start();
    expect(atListen.match).toBe(MATCH_STORE_USER_VERSION);
  });

  it('refuses a match database of a newer version and leaves it as it is', async () => {
    new DurableMatchStore().close();
    const newer = new Database(matches);
    newer.pragma(`user_version = ${MATCH_STORE_USER_VERSION + 1}`);
    newer.close();
    const before = fs.readFileSync(matches);
    await start();
    expect(atListen).toMatchObject({
      match: MATCH_STORE_USER_VERSION + 1,
      refused: true,
    });
    expect(fs.readFileSync(matches).equals(before)).toBe(true);
  });

  it('sweeps the matches the last run left', async () => {
    const store = new DurableMatchStore();
    await store.createMatch(lobby);
    store.close();
    expect(look().status).toBe('lobby');
    await start();
    // A stale lobby is removed by the same sweep that recovers a battle.
    expect(atListen.status).toBeUndefined();
  });
});

describe('once the server listens', () => {
  const HOUR = 3_600_000;
  const LIST = '/api/catalog';
  let asked: string[];
  let port: number;
  let handle: (url: string, res: ServerResponse) => void;

  /** Run what is due, and let the sockets have their turn. */
  async function pass(ms: number): Promise<void> {
    await jest.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 20; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
  }
  /** Gives up after many passes, so that a missing request fails its test. */
  async function until(url: string, ms = 0): Promise<void> {
    for (let tries = 0; tries < 500 && !asked.includes(url); tries += 1)
      await pass(ms);
  }
  const ask = async (url: string) =>
    (await fetch(`http://127.0.0.1:${port}${url}`)).text();

  beforeEach(async () => {
    // Time stands still unless a test moves it; sockets keep running.
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    asked = [];
    handle = (_url, res) => void res.end('app');
    port = await freePort();
    const started: Server = await startMultiplayerHttpServer({
      hostname: '127.0.0.1',
      port,
      packaged: true,
      loadSameHostGuard: () => sameHostGuard,
      loadServerRuntime: () => customServerRuntime,
      loadSoloStart: () => ({
        startWithoutMatchServer: async () => true,
        attachLateHomeDoor: () => undefined,
        battlesPutOff: () => [],
        battlesBeforeApiRequest: () => [],
      }),
      handleRequest: async (req: { url: string }, res: ServerResponse) => {
        asked.push(req.url);
        handle(req.url, res);
      },
    });
    server = started;
    if (!started.listening)
      await new Promise((resolve) => started.once('listening', resolve));
  });

  it('loads the unit list although nobody asks for a page, and only once', async () => {
    await until(LIST, 1000);
    await pass(HOUR);
    expect(asked).toEqual([LIST]);
  });

  it('answers the first page and its parts before it loads the unit list', async () => {
    let finish = () => {};
    handle = (_url, res) => {
      finish = () => void res.end('app');
    };
    const page = ask('/');
    await until('/');
    await pass(5000);
    expect(asked).toEqual(['/']);
    finish();
    expect(await page).toBe('app');
    handle = (_url, res) => void res.end('app');
    // Between the parts of a page the server has nothing to answer.
    await pass(100);
    await ask('/part');
    expect(asked).toEqual(['/', '/part']);

    await until(LIST, 1000);
    expect(asked).toEqual(['/', '/part', LIST]);
  });

  it('loads the unit list in the end when the requests never pause', async () => {
    for (let i = 0; i < 500 && !asked.includes(LIST); i += 1) {
      await ask('/');
      await pass(100);
    }
    expect(asked).toContain(LIST);
  });

  it('loads the unit list in the end when an answer never finishes', async () => {
    handle = (url, res) => void (url === '/' || res.end('app'));
    const open = ask('/').catch(() => undefined);
    await until('/');
    await until(LIST, 1000);
    expect(asked).toEqual(['/', LIST]);
    server?.closeAllConnections();
    await open;
  });
});
