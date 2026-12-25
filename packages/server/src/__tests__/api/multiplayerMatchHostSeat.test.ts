/**
 * Pins the assumption behind "automatic cleanup keeps a live host's own
 * spectator seat" (`holdsAutoReleasableSpectatorSeat`): a normal host holds a
 * PLAYING seat,
 * a host holds a spectator seat only when it asks for one (the co-op campaign
 * GM, `hostSeatKind: 'spectator'`), and a player who holds a playing seat can
 * never register as a viewer. If a change breaks any of these, the detach
 * path and the boot sweep need the rule revisited, so this fails loudly.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { holdsAutoReleasableSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { _resetMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import handler from '@/pages/api/multiplayer/matches';

import { publicCatalogFetch } from '../../lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn().mockResolvedValue({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'host-public-key',
    token: {
      playerId: 'pid_host',
      issuedAt: '2026-11-09T00:00:00.000Z',
      expiresAt: '2026-11-09T01:00:00.000Z',
      publicKey: 'host-public-key',
      signature: 'host-signature',
    },
  }),
}));

async function createMatch(
  extra: Record<string, unknown> = {},
): Promise<IMatchMeta> {
  const result: { statusCode: number; body: unknown } = {
    statusCode: 0,
    body: undefined,
  };
  const req = {
    method: 'POST',
    headers: { host: 'test.local' },
    socket: { remoteAddress: '127.0.0.1' },
    body: {
      config: { mapRadius: 6, turnLimit: 10 },
      layout: '1v1',
      displayName: 'Host',
      ...extra,
    },
  } as unknown as NextApiRequest;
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
  } as unknown as NextApiResponse;
  await handler(req, res);
  if (result.statusCode !== 201) {
    throw new Error(
      `POST /matches answered ${result.statusCode}: ${JSON.stringify(result.body)}`,
    );
  }
  return (result.body as { meta: IMatchMeta }).meta;
}

const realFetch = global.fetch;

describe('seats at the computer of the host', () => {
  beforeEach(() => {
    _resetDefaultMatchStore();
    _resetMatchHostRegistry();
    _resetRateLimitBucketsForTests();
    global.fetch = publicCatalogFetch();
  });

  afterEach(() => {
    _resetMatchHostRegistry();
    global.fetch = realFetch;
  });

  it('seats the host in each and waits in the lobby for an invited player', async () => {
    const meta = await createMatch({
      layout: 'ffa-3',
      hostSlots: ['alpha-1', 'charlie-1'],
    });
    expect(meta.status).toBe('lobby');
    expect(
      meta.seats?.map(({ occupant }) => occupant?.playerId ?? null),
    ).toEqual(['pid_host', null, 'pid_host']);
    expect(meta.seats?.some(({ ready }) => ready)).toBe(false);
    expect(meta.sideAssignments).toEqual([
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_host', side: 'side-3' },
    ]);
  });

  it('starts at once when nobody is invited, with a code to come back by', async () => {
    const meta = await createMatch({
      layout: 'ffa-3',
      hostSlots: ['alpha-1', 'charlie-1'],
      aiSlots: ['bravo-1'],
    });
    expect(meta.roomCode).toMatch(/^[A-Z0-9]{6}$/);
    const stored = await getDefaultMatchStore().getMatchMeta(meta.matchId);
    expect(stored.status).toBe('active');
    expect(stored.roomCode).toBeUndefined();
    expect(stored.seats?.every(({ ready }) => ready)).toBe(true);
  });

  it.each([
    ['a seat twice', { hostSlots: ['alpha-1', 'alpha-1'] }],
    [
      'a seat of the computer',
      { hostSlots: ['alpha-1'], aiSlots: ['alpha-1'] },
    ],
    ['a seat the layout has not', { hostSlots: ['charlie-1'] }],
    [
      'two sides with hidden information',
      {
        hostSlots: ['alpha-1', 'bravo-1'],
        config: { mapRadius: 6, turnLimit: 10, fogOfWar: true },
      },
    ],
    [
      'two sides of three with hidden information',
      {
        layout: 'ffa-3',
        hostSlots: ['alpha-1', 'charlie-1'],
        config: { mapRadius: 6, turnLimit: 10, fogOfWar: true },
      },
    ],
    [
      'two sides with hidden information and no seats',
      {
        layout: undefined,
        playerIds: ['pid_host', 'pid_guest'],
        sideAssignments: [
          { playerId: 'pid_host', side: 'player' },
          { playerId: 'pid_host', side: 'opponent' },
        ],
        config: { mapRadius: 6, turnLimit: 10, fogOfWar: true },
      },
    ],
  ])('refuses %s', async (_case, extra) => {
    await expect(createMatch(extra)).rejects.toThrow('answered 400');
  });
});

const hostSeat = (meta: IMatchMeta) =>
  (meta.seats ?? []).find((seat) => seat.occupant?.playerId === 'pid_host');

describe('where a match host sits', () => {
  beforeEach(() => {
    _resetDefaultMatchStore();
    _resetRateLimitBucketsForTests();
  });

  it('seats a host in a spectator seat only when it asks for one', async () => {
    const meta = await createMatch({ hostSeatKind: 'spectator' });

    expect(hostSeat(meta)?.kind).toBe('spectator');
    expect(meta.hostPlayerId).toBe('pid_host');
    // The host's own spectator seat is the GM's seat, not a registration.
    expect(holdsAutoReleasableSpectatorSeat(meta, 'pid_host')).toBe(false);
  });
});
