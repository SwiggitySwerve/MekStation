/**
 * The force and encounter lists remember Battle Values. After any order of
 * changes to the designs, pilots and catalogs behind them, a list must show
 * what working every value out again gives.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { IForce } from '@/types/force';

import encountersHandler from '@/pages/api/encounters';
import opponentForceHandler from '@/pages/api/encounters/[id]/opponent-force';
import playerForceHandler from '@/pages/api/encounters/[id]/player-force';
import forcesHandler from '@/pages/api/forces';
import assignmentHandler from '@/pages/api/forces/assignments/[id]';
import pilotsHandler from '@/pages/api/pilots';
import improveGunneryHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import designsHandler from '@/pages/api/units/custom';
import designHandler from '@/pages/api/units/custom/[id]';
import revertHandler from '@/pages/api/units/custom/[id]/revert/[version]';
import importHandler from '@/pages/api/units/import';
import {
  deleteCampaignUnitConstruction,
  writeCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { unitBVCache } from '@/services/forces/ForceRepository.bvCache.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPilotRepository, resetPilotRepository } from '@/services/pilots';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { formatUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';
import {
  loadEquipmentCatalog,
  resetCatalogCache,
} from '@/utils/construction/equipmentBV/catalogLoader';

import { resetForceRepository } from '../ForceRepository';
import { resetForceService } from '../ForceService';

type Body = Record<string, unknown>;

async function call<T = Body>(
  handler: NextApiHandler,
  method: RequestMethod,
  query: Record<string, string> = {},
  body: Body = {},
): Promise<{ readonly status: number; readonly data: T }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query,
    body,
  });
  await handler(req, res);
  return { status: res._getStatusCode(), data: res._getJSONData() as T };
}

const FAMILIES: readonly UnitFamily[] = [
  'battlemechs',
  'battlemechs',
  'vehicles',
  'aerospace',
  'battlearmor',
  'infantry',
  'protomechs',
];
const CAMPAIGN = 'campaign-1';

/** The lists as they are, and as they are with nothing remembered. */
async function bothLists() {
  const read = async () => [
    await call(forcesHandler, 'GET'),
    await call(encountersHandler, 'GET'),
  ];
  const remembered = await read();
  const nothingKnown = [
    jest.spyOn(unitBVCache, 'getDesignBV').mockReturnValue(undefined),
    jest.spyOn(unitBVCache, 'getCatalogBV').mockReturnValue(undefined),
    jest.spyOn(unitBVCache, 'setDesignBV').mockReturnValue(undefined),
    jest.spyOn(unitBVCache, 'setCatalogBV').mockReturnValue(undefined),
  ];
  const fresh = await read();
  nothingKnown.forEach((spy) => spy.mockRestore());
  return { remembered, fresh };
}

beforeEach(() => {
  resetForceService();
  resetForceRepository();
  resetPilotRepository();
  resetUnitRepository();
  resetSQLiteService();
  resetCatalogCache();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCatalogCache();
  resetSQLiteService();
});

async function runSequence(seed: number, steps: number): Promise<void> {
  const random = new SeededRandom(seed);
  const pick = <T>(from: readonly T[]): T => from[random.nextInt(from.length)];
  const db = getSQLiteService().getDatabase();
  const catalog = getNodeCanonicalUnitService();
  const stock = (family: UnitFamily) =>
    formatUnitReference(
      pick(catalog.getIndexSync({ family }).slice(0, 12)).id,
      family,
    );

  /** A real design of the family, with a random edit when it is a 'Mech. */
  const payload = (family: UnitFamily): Body => {
    const unit = JSON.parse(
      JSON.stringify(catalog.getByIdSync(stock(family))),
    ) as Body & {
      equipment?: unknown[];
      armor?: { allocation?: Record<string, unknown> };
    };
    if (random.nextInt(2) && unit.equipment?.length)
      unit.equipment.splice(random.nextInt(unit.equipment.length), 1);
    if (random.nextInt(2) && typeof unit.armor?.allocation?.HEAD === 'number')
      unit.armor.allocation.HEAD = random.nextInt(10);
    return { ...unit, family };
  };

  const designs: { id: string; family: UnitFamily }[] = [];
  let made = 0;
  const createDesign = async (handler: NextApiHandler, family: UnitFamily) => {
    const variant = `Test ${++made}`;
    const data = {
      ...payload(family),
      chassis: 'Test',
      model: variant,
      variant,
    };
    const { data: answer } = await call<{
      data?: { id?: string; unitId?: string };
    }>(
      handler,
      'POST',
      {},
      handler === importHandler ? data : { chassis: 'Test', variant, data },
    );
    const id = answer.data?.id ?? answer.data?.unitId;
    if (id) designs.push({ id, family });
    return id !== undefined;
  };
  for (const family of FAMILIES) await createDesign(designsHandler, family);

  const { data: pilot } = await call<{ id: string }>(
    pilotsHandler,
    'POST',
    {},
    {
      mode: 'full',
      options: {
        identity: { name: 'Rookie' },
        type: 'persistent',
        skills: { gunnery: 7, piloting: 7 },
      },
    },
  );
  const forces: string[] = [];
  for (const name of ['One', 'Two', 'Three'])
    forces.push(
      (
        await call<{ id: string }>(
          forcesHandler,
          'POST',
          {},
          { name, forceType: 'lance' },
        )
      ).data.id,
    );
  const { data: encounter } = await call<{ id: string }>(
    encountersHandler,
    'POST',
    {},
    { name: 'Test' },
  );
  await call(
    playerForceHandler,
    'PUT',
    { id: encounter.id },
    { forceId: forces[0] },
  );
  await call(
    opponentForceHandler,
    'PUT',
    { id: encounter.id },
    { forceId: forces[1] },
  );
  const slots = (
    db.prepare('SELECT id FROM force_assignments').all() as { id: string }[]
  ).map(({ id }) => id);
  const assign = (values: Body) =>
    call(assignmentHandler, 'PUT', { id: pick(slots) }, values);

  const ACTIONS: Record<string, () => Promise<boolean>> = {
    'edit a design': async () => {
      const { id, family } = pick(designs);
      return (
        (await call(designHandler, 'PUT', { id }, { data: payload(family) }))
          .status === 200
      );
    },
    'restore an older version': async () => {
      const { id } = pick(designs);
      const versions = db
        .prepare('SELECT version FROM unit_versions WHERE unit_id = ?')
        .all(id) as { version: number }[];
      if (versions.length === 0) return false;
      const version = String(pick(versions).version);
      return (
        (await call(revertHandler, 'POST', { id, version })).status === 200
      );
    },
    'import a design': () => createDesign(importHandler, 'battlemechs'),
    // A restored copy of the data can hold other content under the same id.
    'delete and make again under the same id': async () => {
      const { id, family } = pick(designs);
      const row = db.prepare('SELECT * FROM custom_units WHERE id = ?').get(id);
      const gone = await call(designHandler, 'DELETE', { id });
      if (!row || gone.status !== 200) return false;
      if (random.nextInt(2)) await checked('deleted');
      const again = {
        ...(row as Body),
        data: JSON.stringify(payload(family)),
        current_version: 1,
      };
      const names = Object.keys(again);
      db.prepare(
        `INSERT INTO custom_units (${names.join()}) VALUES (${names.map((n) => `@${n}`).join()})`,
      ).run(again);
      return true;
    },
    'choose a saved design': async () => {
      const { id, family } = pick(designs);
      return (
        (await assign({ unitId: formatUnitReference(id, family) })).status ===
        200
      );
    },
    'choose a stock unit': async () =>
      (await assign({ unitId: stock(pick(FAMILIES)) })).status === 200,
    'choose a campaign unit': async () => {
      const saved = random.nextInt(2) === 1;
      const { id, family } = pick(designs);
      const unitId = saved
        ? formatUnitReference(id, family)
        : stock('battlemechs');
      const rosterUnitId = `roster-${random.nextInt(3)}`;
      const data = saved
        ? { ...payload(family), id }
        : { ...payload('battlemechs'), id: unitId };
      // A refit replaces what is recorded for the slot.
      deleteCampaignUnitConstruction(db, CAMPAIGN, rosterUnitId);
      writeCampaignUnitConstruction(db, {
        campaignId: CAMPAIGN,
        unitId: rosterUnitId,
        unitRef: unitId,
        data: JSON.stringify(data),
        ...(saved
          ? { unitSource: 'custom', sourceVersion: 1 }
          : { unitSource: 'canonical' }),
      });
      return (
        (await assign({ unitId, rosterUnitId, campaignId: CAMPAIGN }))
          .status === 200
      );
    },
    'choose and train the pilot': async () => {
      await assign({ pilotId: pilot.id });
      getPilotRepository().addXp(pilot.id, 1000);
      return (
        (await call(improveGunneryHandler, 'POST', { id: pilot.id })).status ===
        200
      );
    },
    "change a weapon's Battle Value": async () => {
      const equipment = loadEquipmentCatalog();
      const laser = equipment.get('medium-laser')!;
      equipment.set(laser.id, {
        ...laser,
        battleValue: laser.battleValue + 1 + random.nextInt(50),
      });
      return true;
    },
  };

  const happened = new Set<string>();
  const values = new Set<number>();
  const checked = async (what: string) => {
    const { remembered, fresh } = await bothLists();
    expect({ what, lists: remembered }).toEqual({ what, lists: fresh });
    const total = (remembered[0].data.forces as IForce[] | undefined)?.reduce(
      (sum, { stats }) => sum + stats.totalBV,
      0,
    );
    if (total) values.add(total);
  };
  for (let step = 0; step < steps; step++) {
    const [what, act] = pick(Object.entries(ACTIONS));
    if (await act()) happened.add(what);
    await checked(`seed ${seed}, step ${step}: ${what}`);
  }
  // The sequence did something: every kind of change, and many totals.
  expect([...happened].sort()).toEqual(Object.keys(ACTIONS).sort());
  expect(values.size).toBeGreaterThan(10);
}

it.each([1, 2, 3])(
  'shows a fresh Battle Value after every change, sequence %i',
  async (seed) => {
    await runSequence(seed, 80);
  },
);
