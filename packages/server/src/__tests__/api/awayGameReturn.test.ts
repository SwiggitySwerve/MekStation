/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/multiplayer/away-games';

const mockJoin = jest.fn();
jest.mock('@/lib/server/awayGame/defaultAwayGames', () => ({
  getAwayGames: () => ({ join: mockJoin }),
}));

const invitation = { name: 'Robin', address: '192.168.1.20', code: 'ABC23456' };

async function join(returnMatchId: unknown) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    headers: { host: 'localhost' },
    body: { ...invitation, returnMatchId },
  });
  Object.defineProperty(req, 'socket', {
    value: { remoteAddress: '127.0.0.1' },
  });
  await handler(req, res);
  return res._getStatusCode();
}

beforeEach(() => {
  mockJoin.mockReset().mockResolvedValue({ ok: false, error: 'Try again.' });
});

it('retains the game chosen on this computer all the way to the door client', async () => {
  expect(await join('saved-game')).toBe(409);
  expect(mockJoin).toHaveBeenCalledWith({
    ...invitation,
    returnMatchId: 'saved-game',
  });
});

it('never downgrades a malformed return to a new join', async () => {
  for (const id of [false, null, '', '  ', 'x'.repeat(201)]) {
    expect(await join(id)).toBe(400);
  }
  expect(mockJoin).not.toHaveBeenCalled();
});
