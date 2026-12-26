/**
 * The page may name a new pilot, so it can ask for them when the answer to the
 * creation is lost. The name must be one that no other record can have.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import pilotsHandler from '@/pages/api/pilots/index';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { PilotExperienceLevel, PilotType } from '@/types/pilot';
import { generateUUID } from '@/utils/uuid';

beforeEach(() => {
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(() => resetSQLiteService());

const identity = { name: 'Rookie' };
const MODES = [
  {
    mode: 'full',
    options: {
      identity,
      type: PilotType.Persistent,
      skills: { gunnery: 4, piloting: 5 },
    },
  },
  { mode: 'template', template: PilotExperienceLevel.Green, identity },
  { mode: 'random', identity },
  { mode: 'random', identity, skills: { gunnery: 4, piloting: 5 } },
];

async function create(body: object): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    body,
  });
  await pilotsHandler(req, res);
  return res._getStatusCode();
}

const storedIds = () =>
  getPilotRepository()
    .list()
    .map(({ id }) => id);

it.each(MODES)(
  'stores the pilot under the id it was sent: %j',
  async (body) => {
    const id = `pilot-${generateUUID()}`;
    expect(await create({ ...body, id })).toBe(201);
    expect(storedIds()).toEqual([id]);
  },
);

it.each(['pilot-1', generateUUID(), '', null, 7, { id: 1 }])(
  'refuses %j as the id of a new pilot',
  async (id) => {
    expect(await create({ ...MODES[0], id })).toBe(400);
    expect(storedIds()).toEqual([]);
  },
);

it('does not store a second pilot over an existing one', async () => {
  const id = `pilot-${generateUUID()}`;
  await create({ ...MODES[0], id });
  const first = getPilotRepository().getById(id);
  // A stored id counts as the same request sent again.
  expect(await create({ ...MODES[1], id })).toBe(201);
  expect(storedIds()).toEqual([id]);
  expect(getPilotRepository().getById(id)).toEqual(first);
});
