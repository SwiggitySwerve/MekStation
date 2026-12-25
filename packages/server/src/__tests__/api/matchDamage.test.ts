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
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({
    getMatchMeta: async () => ({ hostPlayerId: 'pid_host' }),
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
