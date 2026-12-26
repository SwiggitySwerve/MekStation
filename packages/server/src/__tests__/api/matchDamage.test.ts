/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';

import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { publishRecordReplay } from '@/lib/replay-library/publishRecordReplay';
import handler from '@/pages/api/multiplayer/matches/[id]/damage';

const part = {
  header: { players: [] },
  sequence: 2,
  message: 'Entry 2 is missing.',
  events: [{ sequence: 0 }, { sequence: 1 }],
};
const mockPart = jest.fn();
const mockMeta = jest.fn();
/** A battle the host plays in; its seats name both sides. */
const running = {
  hostPlayerId: 'pid_host',
  playerIds: ['pid_host', 'pid_guest'],
  status: 'active',
  config: { mapRadius: 4, turnLimit: 5 },
  sideAssignments: [
    { playerId: 'pid_host', side: 'player' },
    { playerId: 'pid_guest', side: 'opponent' },
  ],
};
const hidden = { ...running, config: { ...running.config, fogOfWar: true } };
const led = {
  ...hidden,
  seats: [
    {
      kind: 'spectator',
      occupant: { playerId: 'pid_host', displayName: 'Host' },
    },
  ],
  sideAssignments: hidden.sideAssignments.slice(1),
};
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({
    getMatchMeta: async () => mockMeta(),
    intactMatchPart: mockPart,
  }),
}));
jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn(),
}));
jest.mock('@/lib/replay-library/publishRecordReplay', () => ({
  publishRecordReplay: jest.fn(),
}));

async function call(method: 'GET' | 'POST', playerId = 'pid_host') {
  jest
    .mocked(authenticateRequest)
    .mockResolvedValue({ ok: true, playerId } as never);
  const { req, res } = createMocks({ method, query: { id: 'm1' } });
  await handler(req as never, res as never);
  return { status: res._getStatusCode(), data: res._getJSONData() as object };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPart.mockReturnValue(part);
  mockMeta.mockReturnValue(running);
});

it('names the damaged entry to the host and saves what comes before', async () => {
  const answer = {
    status: 200,
    data: { damage: 'Entry 2 is missing.', intact: 2 },
  };
  expect(await call('GET')).toEqual(answer);
  expect(publishRecordReplay).not.toHaveBeenCalled();
  expect(await call('POST')).toEqual(answer);
  expect(publishRecordReplay).toHaveBeenCalledWith(
    'm1',
    part.header,
    part.events,
    'Battle With a Damaged Record',
  );
});

it('tells nobody else, and saves nothing without a sound part', async () => {
  for (const method of ['GET', 'POST'] as const)
    expect((await call(method, 'pid_guest')).status).toBe(404);
  mockPart.mockReturnValue(null);
  expect((await call('GET')).data).toEqual({ damage: null, intact: 0 });
  expect((await call('POST')).status).toBe(409);
  mockPart.mockReturnValue({ ...part, events: [] });
  expect((await call('POST')).status).toBe(409);
  expect(publishRecordReplay).not.toHaveBeenCalled();
});

it.each(['GET', 'POST'] as const)(
  'keeps a hidden battle that still runs from a host who plays: %s',
  async (method) => {
    mockMeta.mockReturnValue(hidden);
    const { status, data } = await call(method);
    expect(status).toBe(403);
    expect(data).toEqual({ error: 'This battle is not over yet.' });
    expect(publishRecordReplay).not.toHaveBeenCalled();
  },
);

it.each([
  ['is over', { ...hidden, status: 'completed' }],
  ['is only led by its host', led],
])('opens a hidden battle that %s', async (_when, meta) => {
  mockMeta.mockReturnValue(meta);
  expect((await call('GET')).data).toMatchObject({ intact: 2 });
  expect((await call('POST')).status).toBe(200);
  expect(publishRecordReplay).toHaveBeenCalledTimes(1);
});
