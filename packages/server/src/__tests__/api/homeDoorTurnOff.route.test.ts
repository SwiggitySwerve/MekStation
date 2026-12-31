/**
 * Turn Off that arrives while the route still looks up what to open for. Both
 * can wait for the same recovery, and Turn Off has nothing to look up.
 *
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';

import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { designFileOf } from '@/lib/server/designFile';
import { createHomeDoor } from '@/lib/server/homeDoor';
import {
  getHomeDoor,
  setHomeDoor,
  watchTurnedOff,
} from '@/lib/server/homeDoorRegistry';
import doorRoute from '@/pages/api/multiplayer/home-door';
import designRoute from '@/pages/api/multiplayer/home-door-designs';

jest.mock('@/lib/server/homeDoorGameOver', () => ({
  watchGameOver: () => () => undefined,
}));
jest.mock('@/lib/server/designFile', () => ({ designFileOf: jest.fn() }));
jest.mock('@/api-routes/routeHelpers', () => ({
  ...jest.requireActual<object>('@/api-routes/routeHelpers'),
  initializeApiDatabase: () => true,
}));
jest.mock('@/lib/multiplayer/server/auth', () => ({
  ...jest.requireActual<object>('@/lib/multiplayer/server/auth'),
  authenticateRequest: jest.fn(),
}));
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({
    getMatchMeta: async () => ({
      matchId: 'match-1',
      hostPlayerId: 'pid_host',
      status: 'lobby',
      roomCode: 'ABC234',
    }),
  }),
}));

const address = '127.0.0.1';

async function call(
  route: typeof doorRoute,
  method: 'POST' | 'DELETE',
  body = {},
  beforeRoute?: () => Promise<unknown>,
) {
  const { req, res } = createMocks({
    method,
    headers: { host: 'localhost:3600' },
    body,
  });
  if (beforeRoute) {
    watchTurnedOff(req);
    await beforeRoute();
  }
  await route(req as never, res as never);
  return { status: res._getStatusCode(), data: res._getJSONData() };
}

beforeEach(() => {
  setHomeDoor(
    createHomeDoor({
      port: 0,
      listAddresses: () => [{ name: 'lo', address, netmask: '255.0.0.0' }],
      handleRequest: async () => undefined,
      acceptSocket: () => undefined,
    }),
  );
  jest
    .mocked(authenticateRequest)
    .mockResolvedValue({ ok: true, playerId: 'pid_host' } as never);
  jest.mocked(designFileOf).mockResolvedValue({
    version: 1,
    name: 'Archer',
    filename: 'Archer.mtf',
    text: 'chassis:Archer\n',
    caveats: [],
  });
});
afterEach(async () => {
  await getHomeDoor()?.close();
  setHomeDoor(undefined);
});

const openings = [
  ['a game', doorRoute, { address, matchId: 'match-1' }],
  ['a shared design', designRoute, { address, unitId: 'a' }],
] as const;

it.each(openings)(
  'refuses %s turned off before the route starts',
  async (_name, route, body) => {
    const opening = await call(route, 'POST', body, () =>
      call(doorRoute, 'DELETE'),
    );
    expect(opening).toMatchObject({
      status: 409,
      data: { error: expect.stringContaining('turned off') },
    });
    expect(getHomeDoor()!.status().open).toBe(false);
    expect(await call(route, 'POST', body)).toMatchObject({ status: 200 });
  },
);

it.each(openings)(
  'keeps the door closed for %s',
  async (_name, route, body) => {
    const opening = call(route, 'POST', body);
    const off = await call(doorRoute, 'DELETE');
    expect(off).toMatchObject({
      status: 200,
      data: { status: { open: false } },
    });

    expect(await opening).toMatchObject({
      status: 409,
      data: { error: expect.stringContaining('turned off') },
    });
    expect(getHomeDoor()!.status().open).toBe(false);

    expect(await call(route, 'POST', body)).toMatchObject({
      status: 200,
      data: { status: { open: true } },
    });
  },
);
