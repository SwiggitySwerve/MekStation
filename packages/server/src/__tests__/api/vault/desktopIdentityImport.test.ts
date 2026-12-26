/**
 * A computer stays the same player when its data is replaced by an import:
 * the desktop app's real export, import and swap, on databases the real
 * server wrote, read through the real routes.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import tokenRoute from '@/pages/api/multiplayer/auth/token';
import identityRoute from '@/pages/api/vault/identity';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getIdentityRepository,
  resetIdentityRepository,
} from '@/services/vault/IdentityRepository';

import {
  computerDatabase,
  exportComputer,
  importInto,
} from '../../helpers/desktopData';

let root: string;

function shutDown(): void {
  resetIdentityRepository();
  resetSQLiteService();
}

/** Starts the server on one computer's data. */
async function runOn(computer: string): Promise<void> {
  shutDown();
  _resetRateLimitBucketsForTests();
  const database = computerDatabase(root, computer);
  await mkdir(path.dirname(database), { recursive: true });
  getSQLiteService({ path: database }).initialize();
}

async function send(
  route: NextApiHandler,
  body?: object,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: body ? 'POST' : 'GET',
    headers: { host: '127.0.0.1:3600' },
    socket: { remoteAddress: '127.0.0.1' } as never,
    body: body as never,
  });
  await route(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as Record<string, unknown>,
  };
}

/** Who plays here, as the page and the other players see it. */
async function player(password?: string): Promise<unknown> {
  const { publicIdentity, hasPassword } = (await send(identityRoute)).body;
  const { status, body } = await send(tokenRoute, { password });
  expect(status).toBe(200);
  return { publicIdentity, hasPassword, playerId: body.playerId };
}

/** Starts a new computer whose player has this name. */
async function newPlayer(computer: string, password?: string) {
  await runOn(computer);
  await send(identityRoute, { displayName: computer, password });
  return player(password);
}

async function bring(from: string, to: string, crashes = false): Promise<void> {
  shutDown();
  const file = await exportComputer(root, from);
  await importInto(root, to, file, crashes);
  await runOn(to);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'desktop-identity-'));
});
afterEach(() => {
  shutDown();
  rmSync(root, { recursive: true, force: true });
});

it('keeps each computer its own player when data goes there and back', async () => {
  const desk = await newPlayer('desk');
  await bring('desk', 'laptop');
  expect((await send(identityRoute)).body).toMatchObject({
    hasIdentity: false,
  });
  const laptop = await newPlayer('laptop');
  expect(laptop).not.toEqual(desk);

  await bring('laptop', 'desk');
  expect(await player()).toEqual(desk);
  await bring('desk', 'laptop');
  expect(await player()).toEqual(laptop);
});

it.each([undefined, 'right-password'])(
  'keeps the identity of the importing computer, password %p',
  async (password) => {
    await newPlayer('desk');
    const laptop = await newPlayer('laptop', password);
    await bring('desk', 'laptop', true);

    expect(await player(password)).toEqual(laptop);
    // The other computer's name stays, without its key.
    const all = await getIdentityRepository().getAll();
    expect(all.map((row) => row.displayName).sort()).toEqual([
      'desk',
      'laptop',
    ]);
  },
);

it.each([
  ['never had an identity', async () => runOn('desk')],
  [
    'has no saved data yet',
    async () => {
      await mkdir(path.join(root, 'desk', 'data'), { recursive: true });
    },
  ],
])(
  'keeps the identity when the other computer %s',
  async (_what, startDesk) => {
    const laptop = await newPlayer('laptop');
    await startDesk();
    await bring('desk', 'laptop');
    expect(await player()).toEqual(laptop);
  },
);

it('plays as itself when the file claims its identity with another key', async () => {
  const laptop = await newPlayer('laptop');
  await bring('laptop', 'desk');
  getSQLiteService().getDatabase().exec(`
    UPDATE vault_identities SET public_key = 'forged', is_active = 1;
  `);
  await bring('desk', 'laptop');
  expect(await player()).toEqual(laptop);
});
