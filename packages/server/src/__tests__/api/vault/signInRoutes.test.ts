/**
 * The sign-in routes with a real vault identity and real keys: what the
 * right password gives, what a wrong one gives, and which fields leave the
 * server.
 */

import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { IStoredIdentity } from '@/types/vault';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import tokenRoute from '@/pages/api/multiplayer/auth/token';
import identityRoute from '@/pages/api/vault/identity';
import unlockRoute from '@/pages/api/vault/identity/unlock';
import { createIdentity } from '@/services/vault/IdentityService';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

let mockActive: IStoredIdentity | null = null;
jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => ({
    getActive: async () => mockActive,
    hasIdentity: async () => mockActive !== null,
    saveFirst: async (identity: IStoredIdentity) => {
      mockActive = identity;
      return true;
    },
  }),
}));

const PASSWORD = 'right-password';
let identity: IStoredIdentity;

beforeAll(async () => {
  identity = await createIdentity('Commander', PASSWORD);
});

beforeEach(() => {
  _resetRateLimitBucketsForTests();
  mockActive = identity;
});

async function send(
  route: NextApiHandler,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    headers: { host: '127.0.0.1:3001' },
    socket: { remoteAddress: '127.0.0.1' } as never,
    ...(body && { body }),
  });
  await route(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as Record<string, unknown>,
  };
}

describe('the player token', () => {
  it('is signed for the active identity, bound to nothing, and accepted by the server', async () => {
    const before = Date.now();
    const { status, body } = await send(tokenRoute, 'POST', {
      password: PASSWORD,
      ttlMs: 90_000,
    });
    const after = Date.now();

    expect(status).toBe(200);
    const token = decodeTokenFromWire(body.token as string);
    if (!token) throw new Error('The token cannot be read');
    const playerId = derivePlayerId(
      new Uint8Array(Buffer.from(identity.publicKey, 'base64')),
    );
    expect(Object.keys(token)).toEqual([
      'playerId',
      'issuedAt',
      'expiresAt',
      'publicKey',
      'signature',
    ]);
    expect(token.playerId).toBe(playerId);
    expect(token.publicKey).toBe(identity.publicKey);
    const issued = Date.parse(token.issuedAt);
    expect(issued).toBeGreaterThanOrEqual(before);
    expect(issued).toBeLessThanOrEqual(after);
    expect(Date.parse(token.expiresAt) - issued).toBe(90_000);
    expect(await verifyPlayerToken(token)).toMatchObject({
      ok: true,
      playerId,
    });
    expect(body).toEqual({
      token: body.token,
      playerId,
      displayName: 'Commander',
      publicKey: identity.publicKey,
      expiresAt: token.expiresAt,
    });
  });

  it.each([
    ['one hour when no lifetime is asked', undefined, 60 * 60 * 1000],
    ['six hours when that is asked', 6 * 60 * 60 * 1000, 6 * 60 * 60 * 1000],
  ])('lasts %s', async (_what, ttlMs, expected) => {
    const { body } = await send(tokenRoute, 'POST', {
      password: PASSWORD,
      ttlMs,
    });
    const token = decodeTokenFromWire(body.token as string);
    if (!token) throw new Error('The token cannot be read');
    expect(Date.parse(token.expiresAt) - Date.parse(token.issuedAt)).toBe(
      expected,
    );
  });

  it('is refused for more than six hours', async () => {
    const ttlMs = 6 * 60 * 60 * 1000 + 1;
    expect(
      (await send(tokenRoute, 'POST', { password: PASSWORD, ttlMs })).status,
    ).toBe(400);
  });

  it('is refused for a wrong password', async () => {
    expect(await send(tokenRoute, 'POST', { password: 'wrong-one' })).toEqual({
      status: 401,
      body: { error: 'Wrong password. Check it and try again.' },
    });
  });

  it('is refused without an identity', async () => {
    mockActive = null;
    expect(
      (await send(tokenRoute, 'POST', { password: PASSWORD })).status,
    ).toBe(404);
  });
});

describe('the public identity', () => {
  const publicFields = () => ({
    displayName: 'Commander',
    publicKey: identity.publicKey,
    friendCode: identity.friendCode,
  });

  it.each([undefined, 'wolf'])(
    'is all that reading and unlocking give, avatar %p',
    async (avatar) => {
      mockActive = { ...identity, avatar };
      const publicIdentity = { ...publicFields(), ...(avatar && { avatar }) };

      expect(await send(identityRoute, 'GET')).toEqual({
        status: 200,
        body: {
          hasIdentity: true,
          publicIdentity,
          hasPassword: true,
          needsPassword: false,
        },
      });
      expect(await send(unlockRoute, 'POST', { password: PASSWORD })).toEqual({
        status: 200,
        body: { success: true, publicIdentity },
      });
    },
  );

  it('is all that creating an identity gives', async () => {
    mockActive = null;
    const { status, body } = await send(identityRoute, 'POST', {
      displayName: 'Recruit',
      password: PASSWORD,
    });
    const stored = mockActive as IStoredIdentity | null;
    expect(status).toBe(201);
    expect(body).toEqual({
      success: true,
      publicIdentity: {
        displayName: 'Recruit',
        publicKey: stored?.publicKey,
        friendCode: stored?.friendCode,
      },
    });
  });

  it('is not given for a wrong password', async () => {
    expect(await send(unlockRoute, 'POST', { password: 'wrong-one' })).toEqual({
      status: 401,
      body: { error: 'Invalid password' },
    });
  });
});
