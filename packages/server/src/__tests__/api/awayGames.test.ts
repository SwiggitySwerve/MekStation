/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/multiplayer/away-games';
import { createIdentity } from '@/services/vault/IdentityService';

const mockGetActive = jest.fn();
const mockRequest = jest.fn();
const mockCheck = jest.fn();
jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => ({ getActive: mockGetActive }),
}));
jest.mock('@/lib/server/awayGame/defaultAwayGames', () => ({
  getAwayGames: () => ({ request: mockRequest, check: mockCheck }),
}));

const form = { action: 'ask', name: 'Robin', address: '192.168.1.20' };
const pending = { requestId: 'id', word: 'Cedar' };
async function post(body: object, remoteAddress = '127.0.0.1') {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    headers: { host: 'localhost' },
    body,
  });
  Object.defineProperty(req, 'socket', { value: { remoteAddress } });
  await handler(req, res);
  return { status: res._getStatusCode(), json: res._getJSONData() };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRequest.mockResolvedValue({ ok: true, value: pending });
});

it('signs only as the local device, and returns only the request number and word', async () => {
  const device = await createIdentity('Robin');
  mockGetActive.mockResolvedValue(device);
  expect(await post(form)).toEqual({ status: 202, json: pending });
  expect(mockRequest).toHaveBeenCalledWith(
    { name: 'Robin', address: form.address },
    expect.objectContaining({ publicKey: device.publicKey }),
  );
  mockCheck.mockResolvedValue({ ok: true, value: { game: { matchId: 'm' } } });
  expect(await post({ action: 'check', requestId: 'id' })).toEqual({
    status: 200,
    json: { game: { matchId: 'm' } },
  });
  expect(mockGetActive).toHaveBeenCalledTimes(1);
});

it('refuses a non-loopback peer even with a loopback Host and a made-up password for an open key', async () => {
  mockGetActive.mockResolvedValue(await createIdentity('Robin'));
  expect(
    (await post({ ...form, password: 'unused' }, '192.168.1.10')).status,
  ).toBe(403);
  expect(mockRequest).not.toHaveBeenCalled();
});

it('requires the right password for a protected identity', async () => {
  const device = await createIdentity('Robin', 'password-test');
  mockGetActive.mockResolvedValue(device);
  expect((await post(form)).status).toBe(400);
  expect((await post({ ...form, password: 'wrong' })).status).toBe(401);
  expect(mockRequest).not.toHaveBeenCalled();
  expect((await post({ ...form, password: 'password-test' })).status).toBe(202);
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

it('validates the destination and name before it even opens the key', async () => {
  for (const change of [
    { address: '127.0.0.1' },
    { name: '  ' },
    { password: 1234 },
    { publicKey: 'somebody-else' },
  ])
    expect((await post({ ...form, ...change })).status).toBe(400);
  expect(mockGetActive).not.toHaveBeenCalled();
});

it('keeps the chosen game on a device request and refuses an empty selection', async () => {
  mockGetActive.mockResolvedValue(await createIdentity('Robin'));
  expect((await post({ ...form, returnMatchId: 'saved' })).status).toBe(202);
  expect(mockRequest).toHaveBeenCalledWith(
    { name: form.name, address: form.address, returnMatchId: 'saved' },
    expect.anything(),
  );
  expect((await post({ ...form, returnMatchId: '' })).status).toBe(400);
  expect(mockRequest).toHaveBeenCalledTimes(1);
});
