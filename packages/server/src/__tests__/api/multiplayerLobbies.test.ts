/**
 * `GET /api/multiplayer/lobbies` endpoint tests — M3.
 *
 * Covers the Joinable-Lobby Endpoint requirement: an authenticated
 * request returns the joinable-lobby projection; an unauthenticated
 * request is rejected `401`.
 */

import type { IPlayerRef } from '@/types/multiplayer/Player';

import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import handler from '@/pages/api/multiplayer/lobbies';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { mockReqRes } from './nextApiMocks';

const authMock = jest.fn();
jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: (...args: unknown[]) => authMock(...args),
}));

const HOST: IPlayerRef = { playerId: 'pid_host', displayName: 'Host' };

describe('GET /api/multiplayer/lobbies', () => {
  beforeEach(() => {
    _resetDefaultMatchStore();
    authMock.mockReset();
  });

  it('rejects an unauthenticated request with 401', async () => {
    // Scenario: Unauthenticated request rejected.
    authMock.mockResolvedValue({ ok: false, reason: 'malformed' });
    const { req, res, result } = mockReqRes({});
    await handler(req, res);
    expect(result.statusCode).toBe(401);
  });

  it('includes spectatable matches when requested', async () => {
    authMock.mockResolvedValue({
      ok: true,
      playerId: 'pid_viewer',
      publicKey: 'pk',
      token: {},
    });
    const store = getDefaultMatchStore();
    const now = new Date().toISOString();
    await store.createMatch({
      matchId: 'm-live',
      hostPlayerId: HOST.playerId,
      playerIds: [HOST.playerId],
      sideAssignments: [{ playerId: HOST.playerId, side: 'player' }],
      status: 'active',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
      layout: '1v1',
      seats: defaultSeats('1v1'),
    });
    const { req, res, result } = mockReqRes({
      query: { include: 'spectatable' },
    });
    await handler(req, res);
    expect(result.statusCode).toBe(200);
    const body = result.body as {
      spectatable: Array<{ matchId: string }>;
    };
    expect(body.spectatable).toHaveLength(1);
    expect(body.spectatable[0].matchId).toBe('m-live');
  });

  it('405s a non-GET method', async () => {
    const { req, res, result } = mockReqRes({ method: 'POST' });
    await handler(req, res);
    expect(result.statusCode).toBe(405);
  });
});
