/**
 * A device's own identity over the real routes, keys and database: made
 * without a password, named by the player, locked only when they want it, and
 * never in place of one that is there.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IShareableBundle } from '@/types/vault';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import localSeatsRoute from '@/pages/api/multiplayer/auth/local-seats';
import tokenRoute from '@/pages/api/multiplayer/auth/token';
import identityRoute from '@/pages/api/vault/identity';
import passwordRoute from '@/pages/api/vault/identity/password';
import unlockRoute from '@/pages/api/vault/identity/unlock';
import signRoute from '@/pages/api/vault/sign';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { defaultDeviceName } from '@/services/vault/deviceName';
import {
  getIdentityRepository,
  resetIdentityRepository,
} from '@/services/vault/IdentityRepository';
import {
  createIdentity,
  verifyMessage,
} from '@/services/vault/IdentityService';
import { resetLocalSeatCredentialService } from '@/services/vault/LocalSeatCredentialService';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

const PASSWORD = 'right-password';
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'device-identity-'));
  resetSQLiteService();
  resetIdentityRepository();
  resetLocalSeatCredentialService();
  _resetRateLimitBucketsForTests();
  getSQLiteService({ path: path.join(dir, 'app.db') }).initialize();
});
afterEach(() => {
  resetSQLiteService();
  rmSync(dir, { recursive: true, force: true });
});

async function send(
  route: NextApiHandler,
  method: 'GET' | 'POST' | 'PATCH',
  body: Record<string, unknown> = {},
  {
    host = '127.0.0.1:3600',
    peer = '127.0.0.1',
  }: { readonly host?: string; readonly peer?: string } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    // What a client says of itself; only the peer address is the server's own.
    headers: { host, 'x-forwarded-for': '127.0.0.1', 'x-real-ip': '127.0.0.1' },
    socket: { remoteAddress: peer } as never,
    body: body as never,
  });
  await route(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as Record<string, unknown>,
  };
}
const identity = () => send(identityRoute, 'GET');
const make = (body?: Record<string, unknown>) =>
  send(identityRoute, 'POST', body);
const signIn = (body?: Record<string, unknown>) =>
  send(tokenRoute, 'POST', body);
const changePassword = (body: Record<string, unknown>) =>
  send(passwordRoute, 'POST', body);
const SEAT = {
  action: 'provision',
  seatId: 'local-seat-1',
  label: 'Robin',
  password: 'seat-password',
  expectedGeneration: 0,
  operationId: 'op-1',
};
function expectLegacyKeyFormat(): void {
  // Not the key itself, only what the password opens.
  const row = getSQLiteService()
    .getDatabase()
    .prepare('SELECT encrypted_private_key AS k FROM vault_identities')
    .get() as { k: string };
  expect(JSON.parse(row.k)).toEqual({
    algorithm: 'AES-GCM-256',
    ciphertext: expect.any(String),
    iv: expect.any(String),
    salt: expect.any(String),
  });
}
const activeKey = async () =>
  (await getIdentityRepository().getActive())?.publicKey;

describe('a device without an identity', () => {
  it('says so and suggests a name, without making anything', async () => {
    expect((await identity()).body).toEqual({
      hasIdentity: false,
      publicIdentity: null,
      hasPassword: false,
      needsPassword: false,
      suggestedName: defaultDeviceName(),
    });
    expect(await getIdentityRepository().getAll()).toEqual([]);
  });

  it('gets one without a password or a name, and signs in with it', async () => {
    expect((await make()).status).toBe(201);
    expect((await identity()).body).toMatchObject({
      hasIdentity: true,
      hasPassword: false,
      publicIdentity: { displayName: defaultDeviceName() },
    });

    const { status, body } = await signIn();
    expect(status).toBe(200);
    const token = decodeTokenFromWire(String(body.token));
    if (!token) throw new Error('The token cannot be read');
    expect(token.publicKey).toBe(await activeKey());
    expect(await verifyPlayerToken(token)).toMatchObject({ ok: true });
  });

  it('gets only one when two windows ask at the same moment', async () => {
    const statuses = await Promise.all([make(), make(), make()]);
    expect(statuses.map(({ status }) => status).sort()).toEqual([
      201, 409, 409,
    ]);
    expect(await getIdentityRepository().getAll()).toHaveLength(1);
  });

  it('is refused a sign-in, so the page makes the identity first', async () => {
    expect((await signIn()).status).toBe(404);
  });
});

it('saves only one first identity, also when both were made before either was saved', async () => {
  const [one, other] = await Promise.all([
    createIdentity('One'),
    createIdentity('Other'),
  ]);
  const repository = getIdentityRepository();
  expect(
    await Promise.all([repository.saveFirst(one), repository.saveFirst(other)]),
  ).toEqual([true, false]);
  expect(await activeKey()).toBe(one.publicKey);
});

it('plays as the identity that has its key, whichever row is marked active', async () => {
  const repository = getIdentityRepository();
  const own = await createIdentity('Desk');
  await repository.save(own);
  const imported = await createIdentity('Laptop');
  await repository.save(imported);
  await repository.setActive(imported.id);
  getSQLiteService()
    .getDatabase()
    .prepare(
      "UPDATE vault_identities SET encrypted_private_key = '{}' WHERE id = ?",
    )
    .run(imported.id);

  expect((await identity()).body).toMatchObject({
    hasIdentity: true,
    hasPassword: false,
    publicIdentity: { displayName: 'Desk' },
  });
  expect((await signIn()).body.publicKey).toBe(own.publicKey);
});

it('gives a device an identity when imported data left one without its key', async () => {
  await make({ displayName: 'Other Computer' });
  getSQLiteService()
    .getDatabase()
    .exec(`UPDATE vault_identities SET encrypted_private_key = '{}'`);
  expect((await identity()).body).toMatchObject({ hasIdentity: false });

  expect((await make({ displayName: 'This One' })).status).toBe(201);
  expect((await signIn()).body).toMatchObject({ displayName: 'This One' });
  // The row that came with the data stays.
  expect(await getIdentityRepository().getAll()).toHaveLength(2);
});

describe('an identity with a password', () => {
  let key: string;
  beforeEach(async () => {
    const stored = await createIdentity('Commander', PASSWORD);
    await getIdentityRepository().save(stored);
    key = stored.publicKey;
  });

  it('is not replaced and still asks for its password', async () => {
    expect((await make()).status).toBe(409);
    expect((await identity()).body).toMatchObject({ hasPassword: true });
    expect(await signIn()).toEqual({
      status: 400,
      body: { error: 'Password is required' },
    });
    expect((await signIn({ password: 'wrong-one' })).status).toBe(401);
    expect((await signIn({ password: PASSWORD })).status).toBe(200);
    expect(await activeKey()).toBe(key);
  });

  it('gives its password up only to somebody who knows it, and stays the same player', async () => {
    const before = await signIn({ password: PASSWORD });
    for (const body of [{}, { currentPassword: 'wrong-one' }])
      expect((await changePassword(body)).status).toBe(401);
    expect((await signIn()).status).toBe(400);

    expect(
      (await changePassword({ currentPassword: PASSWORD })).body,
    ).toMatchObject({ success: true, hasPassword: false });
    const after = await signIn();
    expect(after.status).toBe(200);
    expect(after.body.playerId).toBe(before.body.playerId);
    expect(after.body.publicKey).toBe(key);
    // Prepare to reopen this identity in a version that only reads encrypted keys.
    expect((await changePassword({ newPassword: PASSWORD })).status).toBe(200);
    expect((await signIn({ password: PASSWORD })).body.playerId).toBe(
      before.body.playerId,
    );
    expectLegacyKeyFormat();
  });

  it('still limits how often a password is guessed', async () => {
    for (let guess = 0; guess < 5; guess += 1)
      expect((await signIn({ password: 'wrong-one' })).status).toBe(401);
    expect((await signIn({ password: PASSWORD })).status).toBe(429);
  });

  it('limits how often the password is guessed to take it off', async () => {
    for (let guess = 0; guess < 5; guess += 1)
      expect((await changePassword({ currentPassword: 'wrong' })).status).toBe(
        401,
      );
    expect((await changePassword({ currentPassword: PASSWORD })).status).toBe(
      429,
    );
  });

  it('lets nobody set up a seat without it', async () => {
    const provision = (more: Record<string, unknown>) =>
      send(localSeatsRoute, 'POST', { ...SEAT, ...more });
    expect(await provision({})).toMatchObject({
      status: 401,
      body: { code: 'OPERATOR_DENIED' },
    });
    expect((await provision({ operatorPassword: 'wrong-one' })).status).toBe(
      401,
    );
    const { seats } = (await send(localSeatsRoute, 'GET')).body;
    expect(seats).toContainEqual(
      expect.objectContaining({
        seatId: 'local-seat-1',
        status: 'unprovisioned',
      }),
    );
    expect((await provision({ operatorPassword: PASSWORD })).status).toBe(200);
  });

  it('takes no change from another site or computer', async () => {
    expect(
      (
        await send(
          passwordRoute,
          'POST',
          { currentPassword: PASSWORD },
          { host: '192.168.1.20:3816' },
        )
      ).status,
    ).toBe(403);
  });
});

describe('an identity without a password', () => {
  beforeEach(async () => {
    await make({ displayName: 'Den' });
  });

  it('opens as many windows in a minute as a player may need', async () => {
    for (let window = 0; window < 10; window += 1)
      expect((await signIn()).status).toBe(200);
  });

  it('stops a program that signs in without end', async () => {
    for (let window = 0; window < 60; window += 1) await signIn();
    expect((await signIn()).status).toBe(429);
  });

  it('keeps the password of the first when two windows set one at once', async () => {
    const passwords = ['first-password', 'other-password'];
    const answers = await Promise.all(
      passwords.map((newPassword) => changePassword({ newPassword })),
    );
    const statuses = answers.map(({ status }) => status);
    expect([...statuses].sort()).toEqual([200, 409]);
    expect(answers[statuses.indexOf(409)]?.body.error).toMatch(
      /another window/i,
    );
    const signIns = await Promise.all(
      passwords.map((password) => signIn({ password })),
    );
    expect(signIns.map(({ status }) => status)).toEqual(
      statuses.map((status) => (status === 200 ? 200 : 401)),
    );
  });

  it('gets one on request, and is then closed without it', async () => {
    const player = (await signIn()).body.playerId;
    expect((await changePassword({ newPassword: 'short' })).status).toBe(400);
    expect(
      (await changePassword({ newPassword: PASSWORD })).body,
    ).toMatchObject({ success: true, hasPassword: true });
    expect((await signIn()).status).toBe(400);
    expect((await signIn({ password: PASSWORD })).body.playerId).toBe(player);
    expectLegacyKeyFormat();
  });

  it('signs a shared file that others can check', async () => {
    const { status, body } = await send(signRoute, 'POST', {
      contentType: 'unit',
      items: [{ id: 'a', name: 'Atlas' }],
    });
    expect(status).toBe(200);
    const { metadata, payload, signature } = body.bundle as IShareableBundle;
    expect(
      await verifyMessage(
        JSON.stringify(metadata) + payload,
        signature,
        metadata.author,
      ),
    ).toBe(true);
  });

  it('sets up a second player here, whose seat keeps its own password', async () => {
    const mint = (password: string) =>
      send(localSeatsRoute, 'POST', {
        action: 'mint',
        seatId: SEAT.seatId,
        password,
      });
    expect((await send(localSeatsRoute, 'POST', SEAT)).status).toBe(200);
    expect((await mint('wrong-one')).status).toBe(401);
    const { body } = await mint(SEAT.password);
    expect(body.playerId).not.toBe((await signIn()).body.playerId);
  });

  it('never sends its key', async () => {
    const answers = [
      await identity(),
      await signIn(),
      await changePassword({ newPassword: PASSWORD }),
      await changePassword({ currentPassword: PASSWORD }),
    ];
    const { encryptedPrivateKey } =
      (await getIdentityRepository().getActive())!;
    if (!('privateKey' in encryptedPrivateKey)) throw new Error('Still locked');
    expect(JSON.stringify(answers)).not.toContain(
      encryptedPrivateKey.privateKey,
    );
  });
});

/**
 * A container listens on every address of its network, where a neighbour can
 * name itself localhost in every header.
 */
describe('a request that does not come from this computer', () => {
  const peer = '172.18.0.3';
  const from = (
    route: NextApiHandler,
    body: Record<string, unknown> = {},
    method: 'GET' | 'POST' = 'POST',
  ) => send(route, method, body, { peer });
  const sharing = { contentType: 'unit', items: [{ id: 'a', name: 'Atlas' }] };

  it('makes, uses and changes no identity without a password', async () => {
    expect((await from(identityRoute)).status).toBe(403);
    expect(await getIdentityRepository().getAll()).toEqual([]);

    await make({ displayName: 'Den' });
    for (const [route, body] of [
      [tokenRoute, {}],
      [tokenRoute, { password: 'anything' }],
      [signRoute, sharing],
      [signRoute, { ...sharing, password: 'anything' }],
      [unlockRoute, { password: 'anything' }],
      [passwordRoute, { newPassword: PASSWORD }],
      [localSeatsRoute, SEAT],
    ] as const) {
      const { status, body: answer } = await from(route, body);
      expect([status, answer.error]).toEqual([
        403,
        expect.stringMatching(/password/),
      ]);
    }
    expect((await signIn()).status).toBe(200);
    for (const loopback of ['::1', '::ffff:127.0.0.1'])
      expect(
        (await send(tokenRoute, 'POST', {}, { peer: loopback })).status,
      ).toBe(200);
  });

  it('is told that a password is needed, and plays with one', async () => {
    expect((await from(identityRoute, {}, 'GET')).body).toMatchObject({
      hasIdentity: false,
      needsPassword: true,
    });
    expect((await from(tokenRoute, { password: PASSWORD })).body.error).toMatch(
      /needs a password/,
    );
    expect((await from(identityRoute, { password: PASSWORD })).status).toBe(
      201,
    );
    expect((await from(tokenRoute)).status).toBe(400);
    expect((await from(tokenRoute, { password: 'wrong-one' })).status).toBe(
      401,
    );
    expect((await from(tokenRoute, { password: PASSWORD })).status).toBe(200);
    expect(
      (await from(signRoute, { ...sharing, password: PASSWORD })).status,
    ).toBe(200);
    // Without it nobody could play from there any more.
    expect(
      (await from(passwordRoute, { currentPassword: PASSWORD })).status,
    ).toBe(403);
    expect((await identity()).body).toMatchObject({
      hasPassword: true,
      needsPassword: false,
    });
  });
});

describe('the name a device suggests', () => {
  it.each([
    ['den-pc.lan', 'maria', 'den-pc'],
    ['Marias-Laptop', 'maria', 'Player'],
    ['DESKTOP-MARIA', 'maria', 'Player'],
    ['localhost', 'maria', 'Player'],
    ['', 'maria', 'Player'],
    ['3f2a9c41d07e', 'node', 'Player'],
  ])('for %p used by %p is %p', (host, user, expected) => {
    expect(defaultDeviceName(host, user)).toBe(expected);
  });
});

it('accepts 512 characters at setup and sign-in', async () => {
  const password = 'z'.repeat(512);
  expect((await make({ password })).status).toBe(201);
  expect((await signIn({ password })).status).toBe(200);
});
it('refuses a new 513-character password on both setup paths', async () => {
  const password = 'z'.repeat(513);
  expect((await make({ password })).status).toBe(400);
  expect((await make()).status).toBe(201);
  expect((await changePassword({ newPassword: password })).status).toBe(400);
});
it.each([PASSWORD, undefined])(
  'accepts a legacy password for sign-in, unlock and replacement with %s',
  async (newPassword) => {
    const password = 'z'.repeat(513);
    const stored = await createIdentity('Desk', password);
    await getIdentityRepository().save(stored);
    const before = await signIn({ password });
    expect(before.status).toBe(200);
    expect((await send(unlockRoute, 'POST', { password })).status).toBe(200);
    expect(
      (await changePassword({ currentPassword: password, newPassword })).status,
    ).toBe(200);
    expect((await signIn({ password: newPassword })).body.playerId).toBe(
      before.body.playerId,
    );
  },
);
it.each([64, 65])(
  'issues a compatible co-op name without changing the stored %i-character name',
  async (length) => {
    const displayName = 'A'.repeat(length);
    await getIdentityRepository().save(
      await createIdentity(displayName, PASSWORD),
    );
    const answer = await signIn({ password: PASSWORD });
    expect(answer.status).toBe(200);
    expect(answer.body.displayName).toBe('A'.repeat(64));
    expect((await getIdentityRepository().getActive())?.displayName).toBe(
      displayName,
    );
  },
);

it('keeps a whole character at the end of a shortened play name', async () => {
  const prefix = 'A'.repeat(63);
  const name = prefix + '🚀';
  await getIdentityRepository().save(await createIdentity(name, PASSWORD));
  expect((await signIn({ password: PASSWORD })).body.displayName).toBe(prefix);
  expect((await getIdentityRepository().getActive())?.displayName).toBe(name);
});

it('refuses credentials beyond the legacy request limit before opening a key', async () => {
  const password = 'z'.repeat(1024 * 1024 + 1);
  expect((await signIn({ password })).status).toBe(400);
  expect((await send(unlockRoute, 'POST', { password })).status).toBe(400);
  expect((await changePassword({ currentPassword: password })).status).toBe(
    400,
  );
});
