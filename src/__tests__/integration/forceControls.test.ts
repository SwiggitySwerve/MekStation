/**
 * The Forces screens' store actions, run against the real API handlers and the
 * real force service.
 */
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import { resetForceService } from '@/services/forces/ForceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { useForceStore } from '@/stores/useForceStore';
import { ForcePosition, ForceType, type IForce } from '@/types/force';

import { newPilot } from './forcePilot.test-helpers';
import { appFetch } from './storeApi.test-helpers';

const LOCUST = 'locust-lct-1v';

const store = () => useForceStore.getState();

async function newForce(forceType = ForceType.Lance): Promise<IForce> {
  const id = await store().createForce({ name: 'Alpha', forceType });
  return store().getForce(id!)!;
}

const reload = (force: IForce): IForce => store().getForce(force.id)!;

const leads = (force: IForce) =>
  force.assignments
    .filter((slot) => slot.position === ForcePosition.Lead)
    .map((slot) => slot.slot);

async function warnings(force: IForce): Promise<string[]> {
  const validation = await store().validateForce(force.id);
  return validation!.warnings.map((warning) => warning.code);
}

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

describe('force controls through the API', () => {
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

    await store().promoteToLead(force.assignments[1].id);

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

  it.each(['created', 'copied'])(
    'keeps a force %s while the first list is still on its way',
    async (how) => {
      const source = await newForce();
      let release = () => {};
      const slow = new Promise<void>((resolve) => (release = resolve));
      let held = false;
      global.fetch = (async (input: string, init?: RequestInit) => {
        const response = await appFetch(input, init);
        // The first list is read now and answers only after the change.
        if (!held && !init?.method) {
          held = true;
          await slow;
        }
        return response;
      }) as typeof fetch;
      const opening = store().loadForces();

      const id =
        how === 'created'
          ? await store().createForce({
              name: 'Bravo',
              forceType: ForceType.Lance,
            })
          : await store().cloneForce(source.id, 'Bravo');
      release();
      await opening;

      expect(store().getForce(id!)?.name).toBe('Bravo');
    },
  );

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
