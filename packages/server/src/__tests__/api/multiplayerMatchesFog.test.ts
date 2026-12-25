import type { NextApiRequest, NextApiResponse } from 'next';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import handler from '@/pages/api/multiplayer/matches';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn().mockResolvedValue({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'host-public-key',
    token: {
      playerId: 'pid_host',
      issuedAt: '2026-04-30T00:00:00.000Z',
      expiresAt: '2026-04-30T01:00:00.000Z',
      publicKey: 'host-public-key',
      signature: 'host-signature',
    },
  }),
}));

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly wsUrl: string;
  readonly roomCode?: string;
  readonly meta: IMatchMeta;
}

interface IErrorResponse {
  readonly error: string;
}

interface MockResponse<T> {
  statusCode: number;
  body: T | undefined;
  headers: Record<string, string | readonly string[]>;
}

function mockReqRes(body: unknown): {
  req: NextApiRequest;
  res: NextApiResponse<ICreateMatchResponse | IErrorResponse>;
  result: MockResponse<ICreateMatchResponse | IErrorResponse>;
} {
  const result: MockResponse<ICreateMatchResponse | IErrorResponse> = {
    statusCode: 0,
    body: undefined,
    headers: {},
  };
  const req = {
    method: 'POST',
    headers: { host: 'test.local' },
    query: {},
    body,
  } as unknown as NextApiRequest;
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(payload: ICreateMatchResponse | IErrorResponse) {
      result.body = payload;
      return this;
    },
    setHeader(name: string, value: string | readonly string[]) {
      result.headers[name] = value;
      return this;
    },
  } as unknown as NextApiResponse<ICreateMatchResponse | IErrorResponse>;
  return { req, res, result };
}

function createdMeta(
  result: MockResponse<ICreateMatchResponse | IErrorResponse>,
): IMatchMeta {
  expect(result.statusCode).toBe(201);
  expect(result.body).toBeDefined();
  const body = result.body;
  if (!body || 'error' in body) {
    throw new Error('Expected create-match response');
  }
  return body.meta;
}

describe('POST /api/multiplayer/matches fog config', () => {
  beforeEach(() => {
    _resetDefaultMatchStore();
    _resetRateLimitBucketsForTests();
  });

  it('seats a tactical host in the first human seat and adds no spectator', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20 },
      layout: '1v1',
      displayName: 'Host',
    });

    await handler(req, res);

    const seats = createdMeta(result).seats ?? [];
    const humans = seats.filter((seat) => seat.kind === 'human');
    expect(humans).toHaveLength(2);
    expect(humans[0]?.slotId).toBe('alpha-1');
    expect(humans[0]?.occupant?.playerId).toBe('pid_host');
    expect(humans[1]?.occupant).toBeNull();
    expect(seats.some((seat) => seat.kind === 'spectator')).toBe(false);
  });

  it('defaults omitted fog config to false in match metadata', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20 },
      layout: '1v1',
      displayName: 'Host',
    });

    await handler(req, res);

    expect(createdMeta(result).config).toMatchObject({
      mapRadius: 8,
      turnLimit: 20,
      fogOfWar: false,
    });
  });

  it('preserves selected fog config in match metadata', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: true },
      layout: '1v1',
      displayName: 'Host',
    });

    await handler(req, res);

    expect(createdMeta(result).config).toMatchObject({
      mapRadius: 8,
      turnLimit: 20,
      fogOfWar: true,
    });
  });

  it('refuses hidden information with more than two sides', async () => {
    const create = async (fogOfWar: boolean) => {
      const { req, res, result } = mockReqRes({
        config: { mapRadius: 8, turnLimit: 20, fogOfWar },
        layout: 'ffa-3',
        displayName: 'Host',
      });
      await handler(req, res);
      return result.statusCode;
    };

    expect(await create(true)).toBe(400);
    expect(await create(false)).toBe(201);
  });

  it('preserves explicit unit bootstrap selected by the create-match UI', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
      layout: '1v1',
      displayName: 'Host',
      unitBootstrap: [
        {
          unitId: 'host-selected-atlas',
          unitRef: 'atlas-as7-d',
          side: 'player',
          name: 'Atlas AS7-D 1',
          pilotRef: 'host-selected-pilot',
          gunnery: 3,
          piloting: 4,
          startHex: { q: -2, r: 0 },
        },
        {
          unitId: 'guest-selected-marauder',
          unitRef: 'marauder-mad-3r',
          side: 'opponent',
          name: 'Marauder MAD-3R 1',
          pilotRef: 'guest-selected-pilot',
          gunnery: 4,
          piloting: 5,
          startHex: { q: 2, r: 0 },
        },
      ],
    });

    await handler(req, res);

    expect(createdMeta(result).unitBootstrap).toEqual([
      expect.objectContaining({
        unitId: 'host-selected-atlas',
        unitRef: 'atlas-as7-d',
        side: 'player',
      }),
      expect.objectContaining({
        unitId: 'guest-selected-marauder',
        unitRef: 'marauder-mad-3r',
        side: 'opponent',
      }),
    ]);
  });

  it('conceals unit ids and start hexes only in a fogged match', async () => {
    const create = async (fogOfWar: boolean) => {
      const { req, res, result } = mockReqRes({
        config: { mapRadius: 8, turnLimit: 20, fogOfWar },
        layout: '1v1',
        displayName: 'Host',
      });
      await handler(req, res);
      const meta = createdMeta(result);
      const stored = await getDefaultMatchStore().getMatchMeta(meta.matchId);
      return stored.unitBootstrap?.map(({ unitId, startHex }) => ({
        unitId,
        r: startHex?.r,
      }));
    };

    expect(await create(true)).toEqual([
      { unitId: 'player-1', r: undefined },
      { unitId: 'opponent-1', r: undefined },
    ]);
    expect(await create(false)).toEqual([
      { unitId: 'player-1-atlas-as7-d', r: 0 },
      { unitId: 'opponent-1-marauder-mad-3r', r: 0 },
    ]);
  });

  it('refuses a match with a unit no battle can use', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20 },
      layout: '1v1',
      displayName: 'Host',
      unitBootstrap: [
        {
          unitId: 'host-gun',
          unitRef: 'gunemplacements:x',
          side: 'player',
          name: 'Gun Emplacement',
        },
      ],
    });

    await handler(req, res);

    const error = expect.stringContaining('are for look-up only');
    expect(result.statusCode).toBe(400);
    expect(result.body).toEqual({
      code: 'UNSUPPORTED_BATTLE_UNIT',
      error,
      units: [{ unitId: 'host-gun', error }],
    });
  });

  it('refuses a unit that does not exist, and creates no match', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20 },
      layout: '1v1',
      displayName: 'Host',
      unitBootstrap: [
        { unitId: 'host-mech', unitRef: 'no-such-mech', side: 'player' },
      ],
    });

    await handler(req, res);

    expect(result.statusCode).toBe(400);
    expect(result.body).toMatchObject({
      units: [
        {
          unitId: 'host-mech',
          error: 'This unit is not in the catalog. Choose another one.',
        },
      ],
    });
    expect(
      await getDefaultMatchStore().listMatches({ status: 'lobby' }),
    ).toEqual([]);
  });

  it('names units from the catalog, whatever the request calls them', async () => {
    const { req, res, result } = mockReqRes({
      config: { mapRadius: 8, turnLimit: 20 },
      layout: '1v1',
      displayName: 'Host',
      unitBootstrap: [
        {
          unitId: 'host-mech',
          unitRef: 'griffin-grf-1n',
          side: 'player',
          name: 'Atlas AS7-D',
        },
      ],
    });

    await handler(req, res);

    expect(createdMeta(result).unitBootstrap?.[0]?.name).toBe('Griffin GRF-1N');
  });
});
