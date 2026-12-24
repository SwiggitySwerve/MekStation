/**
 * The Forces screens' store actions, run against the real API handlers and the
 * real force service. A URL with no route file answers 404, as the app does.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import forceHandler from '@/pages/api/forces/[id]';
import cloneHandler from '@/pages/api/forces/[id]/clone';
import validateHandler from '@/pages/api/forces/[id]/validate';
import assignmentHandler from '@/pages/api/forces/assignments/[id]';
import forcesHandler from '@/pages/api/forces/index';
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
} from '@/services/pilots/PilotRepository';
import { useForceStore } from '@/stores/useForceStore';
import { ForcePosition, ForceType, type IForce } from '@/types/force';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

const ROUTES: readonly [RegExp, NextApiHandler][] = [
  [/^\/api\/forces$/, forcesHandler],
  [/^\/api\/forces\/assignments\/([^/]+)$/, assignmentHandler],
  [/^\/api\/forces\/([^/]+)\/clone$/, cloneHandler],
  [/^\/api\/forces\/([^/]+)\/validate$/, validateHandler],
  [/^\/api\/forces\/([^/]+)$/, forceHandler],
];

async function appFetch(url: string, init?: RequestInit): Promise<Response> {
  let status = 200;
  let payload: unknown = { error: 'Not Found' };
  const route = ROUTES.find(([pattern]) => pattern.test(url));
  const reply = () =>
    ({
      ok: status < 300,
      status,
      json: async () => payload,
    }) as Response;
  if (!route) {
    status = 404;
    return reply();
  }
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json(body: unknown) {
      payload = body;
      return res;
    },
    setHeader: () => res,
  };
  await route[1](
    {
      method: init?.method ?? 'GET',
      query: { id: route[0].exec(url)?.[1] },
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return reply();
}

const LOCUST = 'locust-lct-1v';

const store = () => useForceStore.getState();

async function newForce(forceType = ForceType.Lance): Promise<IForce> {
  const id = await store().createForce({ name: 'Alpha', forceType });
  return store().getForce(id!)!;
}

const reload = (force: IForce): IForce => store().getForce(force.id)!;

function newPilot(name: string): string {
  return getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: DEFAULT_PILOT_SKILLS,
    startingXp: 0,
    rank: 'MechWarrior',
  }).id!;
}

const leads = (force: IForce) =>
  force.assignments
    .filter((slot) => slot.position === ForcePosition.Lead)
    .map((slot) => slot.slot);

async function warnings(force: IForce): Promise<string[]> {
  const validation = await store().validateForce(force.id);
  return validation!.warnings.map((warning) => warning.code);
}

describe('force controls through the API', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    resetForceService();
    resetForceRepository();
    resetPilotRepository();
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    getForceRepository().initialize();
    useForceStore.setState({ forces: [], error: null });
    global.fetch = appFetch as typeof fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    resetSQLiteService();
  });

  it('assigns a pilot and a unit to a slot', async () => {
    const force = await newForce();
    const slot = force.assignments[0].id;
    const pilot = newPilot('Ada');

    expect(await store().assignPilot(slot, pilot)).toBe(true);
    expect(await store().assignUnit(slot, 'atlas-as7-d')).toBe(true);

    expect(reload(force).assignments[0]).toMatchObject({
      pilotId: pilot,
      unitId: 'atlas-as7-d',
    });
  });

  it('makes a slot the only lead, also when asked twice', async () => {
    const force = await newForce();
    const [first, , third] = force.assignments;
    const ada = newPilot('Ada');
    const bo = newPilot('Bo');
    await store().assignPilot(first.id, ada);
    await store().assignPilot(third.id, bo);

    expect(await store().promoteToLead(third.id)).toBe(true);
    expect(await store().promoteToLead(third.id)).toBe(true);

    expect(leads(reload(force))).toEqual([3]);
    expect(reload(force).assignments.map((slot) => slot.pilotId)).toEqual([
      ada,
      null,
      bo,
      null,
    ]);
  });

  it('keeps one lead when the position is set to lead', async () => {
    const force = await newForce();

    await store().setAssignmentPosition(
      force.assignments[1].id,
      ForcePosition.Lead,
    );

    expect(leads(reload(force))).toEqual([2]);
  });

  it('copies a force with the same pilots, units and single lead', async () => {
    const force = await newForce();
    const third = force.assignments[2].id;
    await store().assignUnit(third, 'atlas-as7-d');
    await store().promoteToLead(third);

    const copy = store().getForce(
      (await store().cloneForce(force.id, 'Alpha Copy'))!,
    )!;

    expect(copy.name).toBe('Alpha Copy');
    expect(leads(copy)).toEqual([3]);
    expect(copy.assignments[2].unitId).toBe('atlas-as7-d');
  });

  it('warns when a force holds more than its type normally does', async () => {
    const force = await newForce(ForceType.Star);
    for (const slot of force.assignments) {
      await store().assignUnit(slot.id, 'atlas-as7-d');
    }
    expect(await warnings(reload(force))).not.toContain('OVER_SIZE');

    await store().updateForce(force.id, { forceType: ForceType.Lance });

    expect(await warnings(reload(force))).toContain('OVER_SIZE');
  });

  it('copies every unit of an over-size force', async () => {
    const force = await newForce(ForceType.Star);
    for (const slot of force.assignments) {
      await store().assignUnit(slot.id, 'atlas-as7-d');
    }
    await store().updateForce(force.id, { forceType: ForceType.Lance });

    const id = await store().cloneForce(force.id, 'Alpha Copy');

    expect(store().getForce(id!)!.stats.assignedUnits).toBe(5);
  });

  it.each([
    ['Inner Sphere and Clan units', ['atlas-as7-d', 'mad-cat-prime'], true],
    ['one Mixed tech unit', ['battle-tripod-r-h3l-2x'], true],
    ['Inner Sphere units only', ['atlas-as7-d'], false],
    [
      'a Clan unit and an unknown one',
      ['mad-cat-prime', 'no-such-unit'],
      false,
    ],
  ])('warns about mixed technology: %s', async (_name, units, mixed) => {
    const force = await newForce();
    for (const [index, unit] of units.entries()) {
      await store().assignUnit(force.assignments[index].id, unit);
    }

    const codes = await warnings(reload(force));

    expect(codes.includes('MIXED_TECH')).toBe(mixed);
  });

  it.each([
    ['an Atlas and two Locusts', ['atlas-as7-d', LOCUST, LOCUST], true],
    ['two Atlases and a Locust', ['atlas-as7-d', 'atlas-as7-d', LOCUST], false],
    ['an Atlas and one Locust', ['atlas-as7-d', LOCUST], false],
    [
      'a unit nobody can read',
      ['atlas-as7-d', LOCUST, LOCUST, 'no-such-unit'],
      false,
    ],
  ])('warns about uneven Battle Value: %s', async (_name, units, uneven) => {
    const force = await newForce();
    for (const [index, unit] of units.entries()) {
      await store().assignUnit(force.assignments[index].id, unit);
    }

    const codes = await warnings(reload(force));

    expect(codes.includes('UNEVEN_BV')).toBe(uneven);
  });
});

describe('force controls on a solo campaign force', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    resetForceService();
    resetForceRepository();
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    getForceRepository().initialize();
    useForceStore.setState({ forces: [], error: null });
    global.fetch = appFetch as typeof fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    resetSQLiteService();
  });

  it('does not demote a lead that a solo workspace deployed', async () => {
    const force = await newForce();
    getForceRepository().updateAssignment(force.assignments[0].id, {
      unitId: 'atlas-as7-d',
      rosterUnitId: 'roster-1',
      campaignId: 'solo-1',
    });
    getSQLiteService().getDatabase().exec(`
      CREATE TABLE solo_campaign_workspaces(
        campaign_id TEXT PRIMARY KEY, owner_id TEXT, enrollment_digest TEXT);
      INSERT INTO solo_campaign_workspaces VALUES ('solo-1', 'o', 'd');
    `);

    expect(await store().promoteToLead(force.assignments[1].id)).toBe(false);

    await store().loadForces();
    expect(leads(reload(force))).toEqual([1]);
  });
});
