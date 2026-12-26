/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';

import { designFileOf } from '@/lib/server/designFile';
import { setHomeDoor } from '@/lib/server/homeDoorRegistry';
import handler from '@/pages/api/multiplayer/home-door-designs';

jest.mock('@/lib/server/designFile', () => ({ designFileOf: jest.fn() }));
jest.mock('@/api-routes/routeHelpers', () => ({
  ...jest.requireActual<object>('@/api-routes/routeHelpers'),
  initializeApiDatabase: () => true,
}));

const door = {
  decide: jest.fn(),
  addresses: jest.fn(() => []),
  status: jest.fn(() => ({ open: false as const })),
  open: jest.fn(),
  share: jest.fn(async () => ({ ok: true as const })),
  unshare: jest.fn(async () => undefined),
  close: jest.fn(),
};
const file = {
  version: 2,
  name: 'Archer ARC-2D',
  filename: 'Archer ARC-2D.mtf',
  text: 'chassis:Archer\n',
};

async function call(
  method: 'POST' | 'DELETE' | 'GET',
  body: object,
  host = 'localhost:3600',
) {
  const { req, res } = createMocks({ method, headers: { host }, body });
  await handler(req as never, res as never);
  return { status: res._getStatusCode(), data: res._getJSONData() as object };
}

beforeEach(() => {
  jest.clearAllMocks();
  setHomeDoor(door);
  jest.mocked(designFileOf).mockResolvedValue({ ...file, caveats: [] });
});
afterAll(() => setHomeDoor(undefined));

it('answers this computer only', async () => {
  for (const method of ['POST', 'DELETE'] as const)
    expect(
      (await call(method, { unitId: 'a' }, '192.168.1.20:3816')).status,
    ).toBe(403);
  expect(designFileOf).not.toHaveBeenCalled();
  expect(door.unshare).not.toHaveBeenCalled();
});

it('shares the file, and stops', async () => {
  const body = { unitId: 'a', address: '192.168.1.20' };
  expect((await call('POST', body)).status).toBe(200);
  expect(door.share).toHaveBeenCalledWith(
    { unitId: 'a', ...file },
    '192.168.1.20',
  );
  expect((await call('DELETE', body)).status).toBe(200);
  expect(door.unshare).toHaveBeenCalledWith('a');
});

it('shares a file that leaves something out only when that is accepted', async () => {
  jest
    .mocked(designFileOf)
    .mockResolvedValue({ ...file, caveats: ['Notes are left out.'] });
  expect((await call('POST', { unitId: 'a' })).data).toMatchObject({
    caveats: ['Notes are left out.'],
  });
  expect(door.share).not.toHaveBeenCalled();
  await call('POST', { unitId: 'a', accept: true });
  expect(door.share).toHaveBeenCalledTimes(1);
});

it('says why a design has no file, and refuses a missing name', async () => {
  jest.mocked(designFileOf).mockResolvedValue({ error: 'Not saved.' });
  expect(await call('POST', { unitId: 'a' })).toEqual({
    status: 409,
    data: { error: 'Not saved.' },
  });
  expect((await call('POST', {})).status).toBe(400);
  expect((await call('GET', { unitId: 'a' })).status).toBe(405);
});
