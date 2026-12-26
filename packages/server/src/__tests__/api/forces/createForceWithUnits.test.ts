/**
 * POST /api/forces with units: the force and its units are stored in one
 * transaction, as the single requests store them, or nothing is.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { IForce } from '@/types/force';

import { createInProcessApiFetch } from '@/lib/campaign/fastForward/inProcessApiRouter';
import forcesHandler from '@/pages/api/forces/index';
import { getEncounterService } from '@/services/encounter/EncounterService';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import { resetForceService } from '@/services/forces/ForceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { ForceType } from '@/types/force';
import { PilotStatus, PilotType } from '@/types/pilot';
import { newRecordId } from '@/utils/uuid';

function reset(): void {
  resetPilotService();
  resetPilotRepository();
  resetForceService();
  resetForceRepository();
  resetSQLiteService();
}
beforeEach(() => {
  reset();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(() => {
  jest.restoreAllMocks();
  reset();
});

const db = () => getSQLiteService().getDatabase();
const api = createInProcessApiFetch();

interface IAnswer {
  readonly error?: string;
  readonly force?: IForce;
}
async function send(method: string, path: string, body?: object) {
  const response = await api(path, { method, body: JSON.stringify(body) });
  return { status: response.status, json: (await response.json()) as IAnswer };
}
const create = (body: object) =>
  send('POST', '/api/forces', {
    name: 'Alpha',
    forceType: ForceType.Lance,
    ...body,
  });
const assign = (id: string, unit: object) =>
  send('PUT', `/api/forces/assignments/${id}`, unit);

function pilot(name: string, status = PilotStatus.Active): string {
  const { id = '' } = getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  });
  getPilotRepository().update(id, { status });
  return id;
}

/** Every stored field but the random ids and the clock, in stored order. */
function storedRows(forceId: string) {
  const force = db().prepare('SELECT * FROM forces WHERE id = ?').get(forceId);
  const slots = db()
    .prepare(
      'SELECT * FROM force_assignments WHERE force_id = ? ORDER BY rowid',
    )
    .all(forceId) as object[];
  const unnamed = {
    id: undefined,
    force_id: undefined,
    created_at: undefined,
    updated_at: undefined,
  };
  return [force as object, ...slots].map((row) => ({ ...row, ...unnamed }));
}
/** How many forces and slots are stored. */
const storedCount = () => {
  getForceRepository().initialize();
  return ['forces', 'force_assignments'].map((table) =>
    db().prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(),
  );
};
const NOTHING = [0, 0];

it('stores the same rows, and the same Battle Value, as one request for each unit', async () => {
  const units = [
    {
      unitId: 'atlas-as7-d',
      pilotId: pilot('Anna'),
      rosterUnitId: 'roster-1',
      campaignId: 'campaign-1',
    },
    { unitId: 'locust-lct-1v', rosterUnitId: 'roster-2' },
    { unitId: 'vehicles:flatbed-truck' },
    { unitId: 'no-such-unit', pilotId: pilot('Bert') },
  ];
  const old = (await create({ forceType: ForceType.Star })).json.force!;
  for (const [index, unit] of units.entries())
    expect((await assign(old.assignments[index].id, unit)).status).toBe(200);
  const read = (await send('GET', `/api/forces/${old.id}`)).json.force!;

  const id = newRecordId('force');
  const { status, json } = await create({
    id,
    forceType: ForceType.Star,
    units,
  });

  expect(status).toBe(201);
  expect(json).toMatchObject({ success: true, id, force: { id } });
  expect(storedRows(id)).toEqual(storedRows(old.id));
  expect(json.force!.stats.totalBV).toBeGreaterThan(1000);
  expect(json.force!.stats).toEqual(read.stats);
  // The answer is what a read of the force gives.
  expect(json.force).toEqual(
    (await send('GET', `/api/forces/${id}`)).json.force,
  );
});

it.each<[string, () => object, string]>([
  ['an unknown pilot', () => ({ unitId: 'u', pilotId: 'nobody' }), 'not found'],
  [
    'a pilot who cannot fight',
    () => ({ unitId: 'u', pilotId: pilot('Kai', PilotStatus.KIA) }),
    '',
  ],
  [
    'a campaign without a roster unit',
    () => ({ unitId: 'u', campaignId: 'c' }),
    'both',
  ],
  [
    'an empty campaign',
    () => ({ unitId: 'u', campaignId: ' ', rosterUnitId: 'r' }),
    'both',
  ],
  [
    'a unit for look-up only',
    () => ({ unitId: 'gunemplacements:x' }),
    'look-up',
  ],
  ['nothing to assign', () => ({}), 'No update provided'],
])(
  'refuses the force, as the single request does the unit, for %s',
  async (_what, make, words) => {
    const invalid = make();
    const { force } = (await create({})).json;
    const alone = await assign(force!.assignments[1].id, invalid);
    expect(alone.status).toBe(400);
    expect(alone.json.error).toContain(words);
    const before = storedCount();

    const listed = await create({
      units: [{ unitId: 'atlas-as7-d' }, invalid, { unitId: 'locust-lct-1v' }],
    });
    expect(listed).toEqual(alone);
    expect(storedCount()).toEqual(before);
  },
);

it('refuses a pilot in two slots of the force', async () => {
  const pilotId = pilot('Anna');
  const { status, json } = await create({
    units: [
      { unitId: 'atlas-as7-d', pilotId },
      { unitId: 'locust-lct-1v', pilotId },
    ],
  });
  expect(status).toBe(400);
  expect(json.error).toBe('Anna is already assigned to slot 1 in this force');
  expect(storedCount()).toEqual(NOTHING);
});

it('refuses more units than the formation has slots', async () => {
  const units = Array.from({ length: 5 }, () => ({ unitId: 'atlas-as7-d' }));
  const { status, json } = await create({ units });
  expect(status).toBe(400);
  expect(json.error).toContain('4 assignment slots, but 5 units');
  expect(storedCount()).toEqual(NOTHING);
});

it('refuses at once a design without a Battle Value, which no launch could use before either', async () => {
  db()
    .prepare(
      `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base, era,
         rules_level, data, created_at, updated_at)
       VALUES ('broken', 'Broken', 'B', 50, 'IS', '3025', 'Standard', '{', '', '')`,
    )
    .run();
  const empty = (await create({})).json.force;
  const slot = empty?.assignments[0]?.id ?? '';
  expect((await assign(slot, { unitId: 'broken' })).status).toBe(200);
  // The old launch stopped here, with the force already stored.
  const { id = '' } = getEncounterService().createEncounter({ name: 'A' });
  for (const side of ['player-force', 'opponent-force'])
    expect(
      await send('PUT', `/api/encounters/${id}/${side}`, {
        forceId: empty?.id,
      }),
    ).toMatchObject({
      status: 500,
      json: { error: expect.stringContaining('Cannot calculate BV') },
    });

  const stored = () => db().prepare('SELECT id FROM forces').all();
  const before = stored();
  expect(await create({ units: [{ unitId: 'broken' }] })).toMatchObject({
    status: 500,
    json: { error: expect.stringContaining('Cannot calculate BV') },
  });
  expect(stored()).toEqual(before);
});

it('stores nothing when the server fails halfway, and one force on a retry', async () => {
  const id = newRecordId('force');
  const request = {
    id,
    units: [{ unitId: 'atlas-as7-d' }, { unitId: 'locust-lct-1v' }],
  };
  const repository = getForceRepository();
  const { updateAssignment } = repository;
  const write = jest
    .spyOn(repository, 'updateAssignment')
    .mockImplementationOnce(updateAssignment)
    .mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });
  expect((await create(request)).status).toBe(500);
  expect(write).toHaveBeenCalledTimes(2);
  expect(storedCount()).toEqual(NOTHING);

  expect((await create(request)).status).toBe(201);
  expect(repository.getAllForces().map((force) => force.id)).toEqual([id]);
});

it.each<[string, () => object]>([
  ['a force', () => ({})],
  [
    'a force with units',
    () => ({
      units: [
        { unitId: 'atlas-as7-d', pilotId: pilot('Anna') },
        { unitId: 'locust-lct-1v' },
      ],
    }),
  ],
])(
  'answers the same when the browser sends %s twice, and stores it once',
  async (_what, make) => {
    const request = { ...make(), id: newRecordId('force') };
    const first = await create(request);
    expect(first.status).toBe(201);
    const rows = storedRows(request.id);

    expect(await create(request)).toEqual(first);
    expect(storedCount()).toEqual([1, 4]);
    expect(storedRows(request.id)).toEqual(rows);
  },
);

it.each(['force-1', 'pilot-1', '', null, 7])(
  'refuses %j as the id of a new force',
  async (id) => {
    expect((await create({ id })).status).toBe(400);
    expect(storedCount()).toEqual(NOTHING);
  },
);

it.each([null, 'atlas-as7-d', 7])(
  'refuses the force for %j in place of a unit',
  async (entry) => {
    const { status } = await create({
      units: [{ unitId: 'atlas-as7-d' }, entry],
    });
    expect(status).toBe(400);
    expect(storedCount()).toEqual(NOTHING);
  },
);

it.each(['atlas-as7-d', null, { 0: { unitId: 'atlas-as7-d' } }])(
  'refuses %j in place of the units',
  async (units) => {
    expect((await create({ units })).status).toBe(400);
    expect(storedCount()).toEqual(NOTHING);
  },
);

it('keeps the tables after a refusal in a database that had none', async () => {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    body: { name: 'A', forceType: ForceType.Lance, units: [{}] },
  });
  await forcesHandler(req, res);
  expect(res._getStatusCode()).toBe(400);
  expect((await create({})).status).toBe(201);
});
