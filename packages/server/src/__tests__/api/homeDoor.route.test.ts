/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';

import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { MatchNotFoundError } from '@/lib/multiplayer/server/IMatchStore';
import { setHomeDoor } from '@/lib/server/homeDoorRegistry';
import handler from '@/pages/api/multiplayer/home-door';

const mockGetMeta = jest.fn();
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({ getMatchMeta: mockGetMeta }),
}));
jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn(),
}));

const door = {
  decide: jest.fn(),
  addresses: jest.fn(() => [{ name: 'eno1', address: '192.168.1.20' }]),
  status: jest.fn(() => ({ open: false as const })),
  open: jest.fn(async () => ({ ok: true as const })),
  share: jest.fn(async () => ({ ok: true as const })),
  unshare: jest.fn(async () => undefined),
  close: jest.fn(async () => undefined),
};
const meta = {
  matchId: 'match-1',
  hostPlayerId: 'pid_host',
  status: 'lobby',
  roomCode: 'ABC234',
};
const body = { address: '192.168.1.20', matchId: 'match-1' };

async function call(
  method: 'GET' | 'POST' | 'DELETE' | 'PUT',
  headers: Record<string, string> = { host: 'localhost:3600' },
  input: object = body,
) {
  const { req, res } = createMocks({ method, headers, body: input });
  await handler(req as never, res as never);
  return { status: res._getStatusCode(), data: res._getData() as string };
}

beforeEach(() => {
  jest.clearAllMocks();
  setHomeDoor(door);
  jest
    .mocked(authenticateRequest)
    .mockResolvedValue({ ok: true, playerId: 'pid_host' } as never);
  mockGetMeta.mockResolvedValue(meta);
});
afterAll(() => setHomeDoor(undefined));

it.each(['GET', 'POST', 'DELETE'] as const)(
  'answers %s from this computer only',
  async (method) => {
    for (const headers of [
      { host: '192.168.1.20:3600' },
      { host: 'localhost:3600', origin: 'http://evil.example' },
    ])
      expect((await call(method, headers as never)).status).toBe(403);
    expect(door.open).not.toHaveBeenCalled();
    expect(door.close).not.toHaveBeenCalled();
    expect(door.status).not.toHaveBeenCalled();
  },
);

it('opens for the host of the battle', async () => {
  expect((await call('POST')).status).toBe(200);
  expect(door.open).toHaveBeenCalledWith({
    address: '192.168.1.20',
    matchId: 'match-1',
    roomCode: 'ABC234',
  });
});

it('opens for a running battle, whose page goes by the match id', async () => {
  mockGetMeta.mockResolvedValue({
    ...meta,
    status: 'active',
    roomCode: undefined,
  });
  expect((await call('POST')).status).toBe(200);
  expect(door.open).toHaveBeenCalledWith({
    address: '192.168.1.20',
    matchId: 'match-1',
    roomCode: 'match-1',
  });
});

describe('once somebody else is the host', () => {
  const moved = {
    ...meta,
    hostPlayerId: 'pid_friend',
    status: 'active',
    firstHost: { playerId: 'pid_host' },
  };

  it('still opens a running battle for whoever hosted first', async () => {
    mockGetMeta.mockResolvedValue(moved);
    expect((await call('POST')).status).toBe(200);
  });

  it.each([
    ['a lobby', { status: 'lobby' }],
    ['a campaign', { coopCampaign: { campaignId: 'camp-1' } }],
    ['a battle somebody else hosted first', { firstHost: { playerId: 'x' } }],
    ['a battle whose first host nobody noted', { firstHost: undefined }],
  ])('does not open %s', async (_name, change) => {
    mockGetMeta.mockResolvedValue({ ...moved, roomCode: 'ABC234', ...change });
    expect((await call('POST')).status).toBe(403);
    expect(door.open).not.toHaveBeenCalled();
  });
});

it('opens for a co-op campaign with the campaign it is for', async () => {
  mockGetMeta.mockResolvedValue({
    ...meta,
    coopCampaign: { campaignId: 'camp-1' },
  });
  expect((await call('POST')).status).toBe(200);
  expect(door.open).toHaveBeenCalledWith(
    expect.objectContaining({ matchId: 'match-1', campaignId: 'camp-1' }),
  );
});

it('refuses anyone else, a missing battle and one battle of a campaign', async () => {
  jest
    .mocked(authenticateRequest)
    .mockResolvedValueOnce({ ok: false, reason: 'expired' });
  expect((await call('POST')).status).toBe(401);
  mockGetMeta.mockResolvedValueOnce({ ...meta, hostPlayerId: 'other' });
  expect((await call('POST')).status).toBe(403);
  for (const gone of [
    { ...meta, status: 'completed' },
    { ...meta, coopCampaign: {}, roomCode: undefined },
  ]) {
    mockGetMeta.mockResolvedValueOnce(gone);
    expect((await call('POST')).status).toBe(404);
  }
  mockGetMeta.mockRejectedValueOnce(new MatchNotFoundError('match-1'));
  expect((await call('POST')).status).toBe(404);
  mockGetMeta.mockResolvedValueOnce({ ...meta, coopMission: {} });
  const reply = await call('POST');
  expect(reply.status).toBe(409);
  expect(reply.data).toContain('from the campaign page');
  expect(door.open).not.toHaveBeenCalled();
});

it('lets only the host, or the first host, forget a device after the battle', async () => {
  const forget = { matchId: 'match-1', action: 'forget', deviceId: 'd' };
  const over = { ...meta, status: 'completed', roomCode: undefined };
  door.decide.mockResolvedValue({ ok: true });
  for (const ended of [
    over,
    {
      ...over,
      hostPlayerId: 'pid_friend',
      firstHost: { playerId: 'pid_host' },
    },
  ]) {
    mockGetMeta.mockResolvedValue(ended);
    expect((await call('POST', undefined, forget)).status).toBe(200);
  }
  expect(door.decide).toHaveBeenCalledTimes(2);
  // Nobody gets in any more, and nobody else decides.
  for (const action of ['allow', 'decline'])
    expect(
      (
        await call('POST', undefined, {
          matchId: 'match-1',
          action,
          requestId: 'r',
        })
      ).status,
    ).toBe(404);
  expect((await call('POST')).status).toBe(404);
  mockGetMeta.mockResolvedValue({ ...over, hostPlayerId: 'other' });
  expect((await call('POST', undefined, forget)).status).toBe(403);
  expect(door.decide).toHaveBeenCalledTimes(2);
  expect(door.open).not.toHaveBeenCalled();
});

it('turns off without a sign-in, and refuses other methods', async () => {
  expect((await call('DELETE')).status).toBe(200);
  expect(door.close).toHaveBeenCalledTimes(1);
  expect((await call('PUT')).status).toBe(405);
});

it('resumes an active battle only as its host and never takes a client address for resume', async () => {
  const resume = (extra = {}) =>
    call('POST', undefined, { matchId: meta.matchId, resume: true, ...extra });
  expect((await resume()).status).toBe(409);
  mockGetMeta.mockResolvedValue({
    ...meta,
    status: 'active',
    roomCode: undefined,
  });
  expect((await resume({ address: body.address })).status).toBe(400);
  jest
    .mocked(authenticateRequest)
    .mockResolvedValueOnce({ ok: true, playerId: 'other' } as never);
  expect((await resume()).status).toBe(403);
  expect(door.open).not.toHaveBeenCalled();
  expect((await resume()).status).toBe(200);
  expect(door.open).toHaveBeenCalledWith({
    matchId: meta.matchId,
    roomCode: meta.matchId,
    resume: true,
  });
});

it('accepts device decisions only from the signed-in host of the requested game', async () => {
  const decide = jest.fn(async () => ({ ok: true as const }));
  setHomeDoor({ ...door, decide });
  const allow = {
    matchId: meta.matchId,
    action: 'allow',
    requestId: 'a-request',
    playerId: 'pid_away',
  };
  jest
    .mocked(authenticateRequest)
    .mockResolvedValueOnce({ ok: false, reason: 'expired' });
  expect((await call('POST', undefined, allow)).status).toBe(401);
  jest
    .mocked(authenticateRequest)
    .mockResolvedValueOnce({ ok: true, playerId: 'other' } as never);
  expect((await call('POST', undefined, allow)).status).toBe(403);
  for (const extra of [
    { action: 'forget' },
    { action: 'decline', playerId: 'pid_away' },
    { playerId: 42 },
    { address: '127.0.0.1' },
  ]) {
    expect((await call('POST', undefined, { ...allow, ...extra })).status).toBe(
      400,
    );
  }
  expect(decide).not.toHaveBeenCalled();
  expect((await call('POST', undefined, allow)).status).toBe(200);
  expect(decide).toHaveBeenCalledWith(meta.matchId, {
    action: 'allow',
    requestId: 'a-request',
    playerId: 'pid_away',
  });
  expect(door.open).not.toHaveBeenCalled();
});
