/**
 * POST /api/pilots with a list: all pilots are stored in one transaction, as
 * the single request stores each, or none is.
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
afterEach(() => {
  jest.restoreAllMocks();
  resetSQLiteService();
});

const newId = () => `pilot-${generateUUID()}`;
const full = (name: string, options: object = {}) => ({
  mode: 'full',
  options: {
    identity: { name },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
    ...options,
  },
});

async function post(body: object) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    body,
  });
  await pilotsHandler(req, res);
  const json = res._getJSONData() as { readonly error?: string };
  return { status: res._getStatusCode(), json };
}

/** Every stored field but the random ids and the clock, in stored order. */
function storedRows() {
  const db = getSQLiteService().getDatabase();
  const rows = (sql: string) => db.prepare(sql).all() as object[];
  return {
    pilots: rows('SELECT * FROM pilots ORDER BY rowid').map((row) => ({
      ...row,
      id: undefined,
      created_at: undefined,
      updated_at: undefined,
    })),
    abilities: rows(
      `SELECT p.name, a.ability_id, a.acquired_game_id, a.designation_kind,
              a.designation_value, a.xp_spent
       FROM pilot_abilities a JOIN pilots p ON p.id = a.pilot_id
       ORDER BY a.rowid`,
    ),
  };
}

const MIXED = [
  full('Zoe', { startingXp: 12, rank: 'MechWarrior' }),
  full('Adam', {
    identity: { name: 'Adam', callsign: 'Ace', affiliation: 'House Davion' },
    abilityIds: ['iron-will'],
  }),
  {
    mode: 'template',
    template: PilotExperienceLevel.Veteran,
    identity: { name: 'Mia' },
  },
];

it('stores the same rows, in the same order, as one request for each', async () => {
  for (const pilot of MIXED) expect((await post(pilot)).status).toBe(201);
  const oneByOne = storedRows();
  expect(oneByOne.pilots).toHaveLength(3);
  expect(oneByOne.abilities).toHaveLength(1);

  getSQLiteService().getDatabase().prepare('DELETE FROM pilots').run();
  const ids = MIXED.map(newId);
  const { status, json } = await post({
    pilots: MIXED.map((pilot, index) => ({ ...pilot, id: ids[index] })),
  });

  expect(status).toBe(201);
  expect(storedRows()).toEqual(oneByOne);
  // The answer holds the pilots as they are stored, in the order sent.
  expect(json).toEqual({
    success: true,
    pilots: ids.map((id) =>
      JSON.parse(JSON.stringify(getPilotRepository().getById(id))),
    ),
  });
});

it.each<[string, object, string]>([
  ['no name', full(' '), 'Pilot name is required'],
  ['bad skills', full('B', { skills: { gunnery: 99, piloting: 5 } }), ''],
  ['a removed ability', full('B', { abilityIds: ['marksman'] }), 'removed'],
  [
    'an id of another kind',
    { ...full('B'), id: 'pilot-1' },
    'Invalid pilot id',
  ],
  ['no mode', { options: full('B').options }, 'mode'],
  ['no options', { mode: 'full' }, 'options'],
])(
  'refuses the whole list, as the single request does, for %s',
  async (_what, invalid, words) => {
    const alone = await post(invalid);
    expect(alone.status).toBe(400);
    expect(alone.json.error).toContain(words);

    const listed = await post({ pilots: [full('A'), invalid, full('C')] });
    expect(listed).toEqual(alone);
    expect(getPilotRepository().list()).toEqual([]);
  },
);

it.each<[string, () => object]>([
  ['a pilot', () => ({ ...full('Anna'), id: newId() })],
  [
    'a pilot with rolled skills',
    () => ({ mode: 'random', identity: { name: 'Anna' }, id: newId() }),
  ],
  [
    'a list',
    () => ({ pilots: MIXED.map((pilot) => ({ ...pilot, id: newId() })) }),
  ],
])(
  'answers the same when the browser sends %s twice, and stores it once',
  async (_what, make) => {
    const body = make();
    const first = await post(body);
    expect(first.status).toBe(201);
    const stored = storedRows();

    expect(await post(body)).toEqual(first);
    expect(storedRows()).toEqual(stored);
  },
);

it('stores nobody when only some of the list are known', async () => {
  const [a, b, c] = ['A', 'B', 'C'].map((name) => ({
    ...full(name),
    id: newId(),
  }));
  await post({ pilots: [a, b] });
  const stored = storedRows();
  for (const pilots of [
    [a, b, c],
    [c, a],
    [a, full('D')],
  ]) {
    expect((await post({ pilots })).status).toBe(400);
    expect(storedRows()).toEqual(stored);
  }
});

it('stores nobody when an id is taken, and leaves its pilot alone', async () => {
  const id = newId();
  await post({ ...full('First'), id });
  const first = getPilotRepository().getById(id);

  const { status } = await post({ pilots: [full('A'), { ...full('B'), id }] });

  expect(status).toBe(400);
  expect(
    getPilotRepository()
      .list()
      .map(({ name }) => name),
  ).toEqual(['First']);
  expect(getPilotRepository().getById(id)).toEqual(first);
});

it('stores nobody when the server fails halfway, and all of them on a retry', async () => {
  const ids = [newId(), newId()];
  const list = {
    pilots: [
      { ...full('A'), id: ids[0] },
      { ...full('B'), id: ids[1] },
    ],
  };
  const read = jest
    .spyOn(getPilotRepository(), 'getById')
    .mockImplementationOnce(getPilotRepository().getById)
    .mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });
  expect((await post(list)).status).toBe(500);
  expect(read).toHaveBeenCalledTimes(2);
  expect(getPilotRepository().list()).toEqual([]);

  expect((await post(list)).status).toBe(201);
  expect(
    getPilotRepository()
      .list()
      .map(({ id }) => id),
  ).toEqual(ids);
});

it.each([null, 'Anna', 7])(
  'refuses the whole list for %j in place of a pilot',
  async (entry) => {
    expect((await post({ pilots: [full('A'), entry] })).status).toBe(400);
    expect(getPilotRepository().list()).toEqual([]);
  },
);

it.each(['Anna', null, { 0: full('A') }])(
  'refuses %j in place of the list',
  async (pilots) => {
    expect((await post({ pilots })).status).toBe(400);
    expect(getPilotRepository().list()).toEqual([]);
  },
);
