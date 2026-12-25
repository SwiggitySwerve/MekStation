/**
 * A finished refit is the design the unit fights with, before and after the
 * campaign is saved. Uses the refit action, the day step, the campaign's own
 * database and the battle builder.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { IRefitWork } from '@/lib/campaign/refit/refitWork';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';
import type { IForce } from '@/types/force';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import assignedDesignHandler from '@/api-routes/campaignAssignedDesignRoute';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { makeRosterPilot } from '@/lib/campaign/processors/__tests__/campaignDays.test-helpers';
import { createRefitProcessor } from '@/lib/campaign/processors/refitProcessor';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { refitWait } from '@/lib/campaign/refit/refitDelivery';
import { partsNeeded } from '@/lib/campaign/repair/partsNeeded';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { readRecordedCatalogDesigns } from '@/lib/multiplayer/server/coopMissionAssignedDesign';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '@/stores/campaign/campaignCommandActions';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import {
  cancelCampaignRefitOrder,
  commitRefitOrder,
  quoteRefit,
} from '@/stores/campaign/campaignRefitActions';
import { ensureCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  AvailabilityRating,
  type IAcquisitionRequest,
} from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { RefitClass } from '@/types/campaign/Refit';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const UNIT = 'roster-atlas';
const atlasUnit: IRosterUnitProjection = {
  unitId: UNIT,
  unitRef: atlas.id,
  unitSource: 'canonical',
  unitName: 'Atlas AS7-D',
  chassisVariant: 'AS7-D',
  readiness: 'Ready',
};
const current: MechBuildConfig = {
  ...STANDARD_50_TON_CONFIGURATION,
  tonnage: 100,
  engineRating: 300,
  totalArmorPoints: 304,
};
const target: MechBuildConfig = { ...current, totalArmorPoints: 300 };

const WORK: IRefitWork = {
  refitClass: RefitClass.C,
  reasons: [],
  hours: 20,
  parts: [{ partId: 'ppc', value: 200_000 }],
  systems: [],
  toStores: [],
  technology: {},
};

const FUNDS = 1_000_000;

const live = () => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();

/** Save the campaign the way the server stores it. */
function save(baseVersion: number): void {
  const { campaignId, units, pilots, missions, activeMissionId, missionCount } =
    roster();
  const result = saveCampaign(
    buildSerializedCampaign(live(), 'device', baseVersion, {
      campaignId: campaignId!,
      units,
      pilots: pilots.map(serializeRosterEntry),
      missions,
      activeMissionId,
      missionCount,
    }),
    baseVersion,
  );
  expect(result.kind).toBe('ok');
}

/** The refit's design: the Atlas with 30 armor on the left arm. */
function saveRefitDesign(changes: Partial<typeof atlas> = {}) {
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'AS7-D Refit',
    data: {
      ...atlas,
      ...changes,
      id: 'editor-tab',
      armor: {
        ...atlas.armor,
        allocation: { ...atlas.armor.allocation, LEFT_ARM: 30 },
      },
    },
  });
  if (!saved.success || !saved.data?.version)
    throw new Error('library save failed');
  return {
    unitRef: saved.data.id,
    sourceVersion: saved.data.version,
    chassis: 'Atlas',
    variant: 'AS7-D Refit',
  };
}

/** The save each refit order makes for itself. */
const saveOrder = jest.fn();

const orderRefit = (design = saveRefitDesign(), work = WORK) =>
  commitRefitOrder({
    unitId: UNIT,
    work,
    targetConfiguration: target,
    saveDesign: async () => design,
  });

const work = () => live().refitOrders![0].hoursCompleted;

/** Advance days until the ordered parts are in and work has begun. */
async function startRefit(): Promise<void> {
  for (let day = 0; day < 400 && work() === 0; day += 1)
    await campaignStore().getState().advanceDay();
  expect(work()).toBeGreaterThan(0);
}

/** Advance days until the refit leaves the queue. */
async function workRefit(): Promise<void> {
  for (let day = 0; day < 400; day += 1) {
    if (live().refitOrders?.[0]?.status !== 'in-progress') return;
    if (!(await campaignStore().getState().advanceDay())) return;
  }
  throw new Error('the refit never finished');
}

type IPreparedBattle = Awaited<ReturnType<typeof buildPreparedBattleData>>;

/** The battle as the campaign launches it now. */
function prepareBattle(): Promise<IPreparedBattle> {
  const [unit] = roster().units;
  return buildPreparedBattleData({
    playerForce: {
      assignments: [
        { unitId: unit.unitRef, pilotId: null, rosterUnitId: unit.unitId },
      ],
    } as unknown as IForce,
    opponentForce: undefined,
    pilots: [],
    campaignRoster: roster().units,
    readCampaignDesign: async (bound) => readAssignedDesign(live().id, bound),
  });
}

/** Armor the unit brings to a battle launched now. */
async function armorInBattle(): Promise<Record<string, number>> {
  const { playerAdapted } = await prepareBattle();
  return playerAdapted[0].armor as Record<string, number>;
}

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  jest
    .spyOn(customUnitApiService, 'getVersion')
    .mockImplementation(async (id, version) => {
      const saved = getVersionRepository().getVersion(id, version);
      return saved
        ? {
            version: saved.version,
            savedAt: saved.savedAt,
            notes: null,
            revertSource: null,
            data: { ...JSON.parse(saved.data), id },
          }
        : null;
    });
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Refit', 'mercenary');
  // The forces store is what every save rebuilds the campaign's forces from.
  const forces = campaignStore().getState().getForcesStore()!;
  forces.getState().updateForce(live().rootForceId, { unitIds: [UNIT] });
  campaignStore()
    .getState()
    .updateCampaign({
      forces: new Map(forces.getState().forces),
      finances: { transactions: [], balance: new Money(FUNDS) },
    });
  roster().initRoster(live().id);
  roster().addUnit(atlasUnit);
  useCampaignPersistenceStore.setState({
    dirty: false,
    saveCampaign: saveOrder.mockReset().mockResolvedValue({ status: 'saved' }),
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
});

it('sends the refitted unit into the next battle', async () => {
  save(0);
  expect((await armorInBattle()).left_arm).toBe(34);
  expect(await orderRefit()).toMatchObject({
    applied: true,
    order: { status: 'in-progress' },
  });
  save(1);
  expect((await armorInBattle()).left_arm).toBe(34);

  await workRefit();
  save(2);
  expect((await armorInBattle()).left_arm).toBe(30);
  expect(roster().units[0]).toMatchObject({
    unitId: UNIT,
    unitName: 'Atlas AS7-D Refit',
  });
  save(3);
});

/** Reopen a battle by its address, asking the campaign's own server route. */
async function reopenBattle(battle: IPreparedBattle): Promise<number> {
  const [unit] = battle.playerAdapted;
  const session = {
    config: { campaignId: live().id },
    units: [{ id: unit.id, unitRef: atlas.id, side: GameSide.Player }],
  } as unknown as IGameSession;
  const [recovered] = await deriveAdaptedUnitsFromSession(
    session,
    undefined,
    battle.assignedCatalogUnits?.map((entry) => ({
      ...entry,
      sessionUnitId: unit.id,
    })),
  );
  return (recovered.armor as Record<string, number>).left_arm;
}

describe('a battle fought before the refit', () => {
  beforeEach(() => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'GET',
        query: { id: live().id, ...Object.fromEntries(url.searchParams) },
      });
      assignedDesignHandler(req, res);
      return {
        status: res._getStatusCode(),
        json: async () => res._getJSONData(),
      } as Response;
    });
  });

  it('opens with the old design while the refit runs and after it', async () => {
    save(0);
    const battle = await prepareBattle();
    expect(await reopenBattle(battle)).toBe(34);
    await orderRefit();
    save(1);
    expect(await reopenBattle(battle)).toBe(34);
    await workRefit();
    save(2);
    expect((await armorInBattle()).left_arm).toBe(30);
    expect(await reopenBattle(battle)).toBe(34);
    // A hosted match reads the same record on the server.
    const hosted = readRecordedCatalogDesigns(
      {
        campaignId: live().id,
        assignedCatalogUnits: battle.assignedCatalogUnits?.map((entry) => ({
          ...entry,
          sessionUnitId: UNIT,
        })),
      },
      new Map([[UNIT, atlas.id]]),
    );
    expect(hosted.get(UNIT)?.design.id).toBe(atlas.id);
  });

  it('opens after a refit that finished before old designs were kept', async () => {
    save(0);
    const battle = await prepareBattle();
    await orderRefit();
    save(1);
    await workRefit();
    save(2);
    for (const table of ['construction', 'assignment'])
      getSQLiteService()
        .getDatabase()
        .prepare(
          `DELETE FROM campaign_unit_${table} WHERE unit_id LIKE 'before-refit:%'`,
        )
        .run();
    expect(await reopenBattle(battle)).toBe(34);
  });

  it('stays closed when the recorded design cannot be proved', async () => {
    save(0);
    const battle = await prepareBattle();
    await orderRefit();
    save(1);
    await workRefit();
    save(2);
    await expect(
      reopenBattle({
        ...battle,
        assignedCatalogUnits: battle.assignedCatalogUnits?.map((entry) => ({
          ...entry,
          digest: 'a'.repeat(64),
        })),
      }),
    ).rejects.toThrow('Cannot verify the assigned design');
  });
});

it('pays for a refit once when it is ordered', async () => {
  const { order } = await orderRefit();
  const price = order!.estimatedCost;
  expect(price).toBeGreaterThan(0);
  expect(live().finances.balance.amount).toBe(FUNDS - price);
  await workRefit();
  expect(
    live().finances.transactions.filter(({ type }) => type === 'repair'),
  ).toHaveLength(1);
});

it('refuses a refit the campaign cannot pay for before saving its design', async () => {
  campaignStore()
    .getState()
    .updateCampaign({
      finances: { transactions: [], balance: new Money(100) },
    });
  const saveDesign = jest.fn();
  const result = await commitRefitOrder({
    unitId: UNIT,
    work: WORK,
    targetConfiguration: target,
    saveDesign,
  });
  expect(result).toMatchObject({
    applied: false,
    reason: expect.stringMatching(/^This costs [\d,]+ C-bills/),
  });
  expect(saveDesign).not.toHaveBeenCalled();
  expect(live().refitOrders ?? []).toEqual([]);
  expect(live().finances.balance.amount).toBe(100);
});

it.each([
  ['returns half the price of a refit cancelled before work starts', 0],
  ['keeps the price once work has started', 1],
])('%s', async (_name, days) => {
  const { order } = await orderRefit();
  if (days > 0) await startRefit();
  const before = live().finances.balance.amount;
  expect(await cancelCampaignRefitOrder(live().id, order!.id)).toMatchObject({
    applied: true,
  });
  expect(live().finances.balance.amount - before).toBe(
    days === 0 ? order!.estimatedCost / 2 : 0,
  );
});

describe('ordered parts', () => {
  const orders = () => live().shoppingList?.items ?? [];
  const spares = () => live().partsInventory ?? [];

  it('arrive before any hour is worked, and go into the unit', async () => {
    const { order } = await orderRefit();
    expect(orders()).toMatchObject([
      { partId: 'ppc', quantity: 1, refitOrderId: order!.id },
    ]);
    expect(orders()[0].price).toBeUndefined();
    expect(removeAcquisitionRequest(orders()[0].id)).toMatchObject({
      applied: false,
    });
    await campaignStore().getState().advanceDay();
    expect(orders()[0].status).toBe('in_transit');
    expect(refitWait(live(), order!.id)).toMatchObject({
      arrivesOn: orders()[0].deliveryDate,
    });
    expect(work()).toBe(0);
    await workRefit();
    expect(live().refitOrders![0].status).toBe('completed');
    expect(live().currentDate.getTime()).toBeGreaterThan(
      new Date(orders()[0].deliveryDate!).getTime(),
    );
    expect(spares()).toEqual([]);
  });

  it('are not on their way once the refit is cancelled', async () => {
    const { order } = await orderRefit();
    await cancelCampaignRefitOrder(live().id, order!.id);
    expect(orders()).toEqual([]);
  });

  it('are not waited for by an order saved before them', async () => {
    await orderRefit();
    campaignStore()
      .getState()
      .updateCampaign({ shoppingList: { items: [] } });
    await campaignStore().getState().advanceDay();
    expect(work()).toBeGreaterThan(0);
  });
});

describe('with a PPC in stores', () => {
  const ppcs = (quantity: number) => ({
    inventoryId: 'lot-ppc',
    partId: 'ppc',
    partName: 'PPC',
    quantity,
    source: 'salvage' as const,
    acquiredAt: '3025-01-01T00:00:00.000Z',
    quality: 'B',
  });
  const work: IRefitWork = {
    ...WORK,
    parts: Array.from({ length: 2 }, () => ({
      partId: 'ppc',
      value: 200_000,
      stock: { partId: 'ppc', name: 'PPC', quantity: 1 },
    })),
  };
  const order = async () => {
    const design = saveRefitDesign();
    return commitRefitOrder({
      unitId: UNIT,
      work,
      targetConfiguration: target,
      saveDesign: async () => design,
    });
  };
  const stock = (quantity: number) =>
    campaignStore()
      .getState()
      .updateCampaign({ partsInventory: [ppcs(quantity)] });

  it('takes it and buys only the other one', async () => {
    stock(1);
    expect(quoteRefit(work)).toMatchObject({
      price: 200_000,
      fromStores: [{ name: 'PPC', quantity: 1 }],
    });
    const result = await order();
    expect(result.order).toMatchObject({
      price: 200_000,
      storedParts: [ppcs(1)],
    });
    expect(live().partsInventory).toEqual([]);
    expect(live().finances.balance.amount).toBe(FUNDS - 200_000);
  });

  it('takes back an order the server refuses, whole, and the campaign plays on', async () => {
    stock(1);
    const design = saveRefitDesign();
    const { finances, partsInventory } = live();
    const reason = 'The refit was not paid for in full.';
    saveOrder.mockImplementationOnce(async () => {
      expect(live()).toMatchObject({
        refitOrders: [{ status: 'in-progress', price: 200_000 }],
        shoppingList: { items: [{ partId: 'ppc' }] },
        partsInventory: [],
      });
      return { status: 'error', errorMessage: reason };
    });
    expect(await orderRefit(design, work)).toEqual({ applied: false, reason });
    expect(live().finances).toBe(finances);
    expect(live().partsInventory).toBe(partsInventory);
    expect(live().refitOrders ?? []).toEqual([]);
    expect(live().shoppingList?.items ?? []).toEqual([]);

    await campaignStore().getState().advanceDay();
    expect(await orderRefit(design, work)).toMatchObject({ applied: true });
    await workRefit();
    expect(roster().units[0].unitSource).toBe('custom');
  });

  it('puts it back when the order is cancelled before work starts', async () => {
    stock(5);
    const { order: placed } = await order();
    expect(placed?.price).toBeUndefined();
    expect(live().partsInventory).toEqual([ppcs(3)]);
    save(0);
    await cancelCampaignRefitOrder(live().id, placed!.id);
    expect(live().partsInventory).toEqual([ppcs(5)]);
    // A second cancel finds the order closed and returns nothing more.
    await cancelCampaignRefitOrder(live().id, placed!.id);
    expect(live().partsInventory).toEqual([ppcs(5)]);
  });

  it('keeps it once work has started', async () => {
    stock(5);
    const { order: placed } = await order();
    await startRefit();
    await cancelCampaignRefitOrder(live().id, placed!.id);
    expect(live().partsInventory).toEqual([ppcs(3)]);
  });
});

it('names the extinct parts a campaign that bars them would wait for', () => {
  const need: IRefitWork = {
    ...WORK,
    parts: ['er-ppc', 'ppc'].map((partId) => ({
      partId,
      name: partId,
      value: 1,
      stock: { partId, name: partId, quantity: 1 },
    })),
  };
  const barred = (
    year: number,
    options: Partial<ICampaignOptions>,
    partsInventory: IPartsInventoryItem[] = [],
  ) => {
    campaignStore()
      .getState()
      .updateCampaign({
        currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
        options: { ...live().options, ...options },
        partsInventory,
      });
    return quoteRefit(need)?.barred;
  };
  const strict = { useAcquisitionSystem: true, noExtinctParts: true };
  expect(barred(3000, strict)).toEqual(['er-ppc']);
  expect(barred(3060, strict)).toEqual([]);
  expect(barred(3000, { ...strict, noExtinctParts: false })).toEqual([]);
  // Nothing is looked for then: every order ships.
  expect(barred(3000, { ...strict, useAcquisitionSystem: false })).toEqual([]);
  // One in stores need not be found.
  const lot: IPartsInventoryItem = {
    inventoryId: 'lot',
    partId: 'er-ppc',
    partName: 'ER PPC',
    quantity: 1,
    source: 'salvage',
    acquiredAt: '3000-01-01T00:00:00.000Z',
  };
  expect(barred(3000, strict, [lot])).toEqual([]);
});

describe('with PPCs on their way to stores', () => {
  const need: IRefitWork = {
    ...WORK,
    parts: Array.from({ length: 2 }, () => ({
      partId: 'ppc',
      value: 200_000,
      stock: { partId: 'ppc', name: 'PPC', quantity: 1 },
    })),
  };
  const orders = () => live().shoppingList?.items ?? [];
  const spare = (
    quantity: number,
    more: Partial<IAcquisitionRequest> = {},
  ): IAcquisitionRequest => ({
    id: 'req-ppc',
    partId: 'ppc',
    partName: 'PPC',
    quantity,
    availability: AvailabilityRating.C,
    isConsumable: false,
    price: quantity * 200_000,
    status: 'in_transit',
    deliveryDate: new Date(
      live().currentDate.getTime() + 3 * 86_400_000,
    ).toISOString(),
    attempts: 1,
    ...more,
  });
  const underway = (order: IAcquisitionRequest) =>
    campaignStore()
      .getState()
      .updateCampaign({ shoppingList: { items: [order] } });

  it('takes them instead of buying, waits for them and leaves the rest', async () => {
    underway(spare(3));
    expect(quoteRefit(need)).toMatchObject({
      price: 0,
      onTheWay: [{ name: 'PPC', quantity: 2 }],
      toBuy: [],
    });
    const { order } = await orderRefit(saveRefitDesign(), need);
    expect(order?.price).toBeUndefined();
    expect(orders()).toMatchObject([
      { id: 'req-ppc', quantity: 1, price: 200_000 },
      { quantity: 2, price: 400_000, refitOrderId: order!.id },
    ]);
    expect(orders()[0]!.refitOrderId).toBeUndefined();
    expect(refitWait(live(), order!.id)).toMatchObject({ parts: ['2 × PPC'] });
    await workRefit();
    // The one the refit did not need is all that reached stores.
    expect(live().partsInventory).toMatchObject([
      { partId: 'ppc', quantity: 1 },
    ]);
  });

  it.each([
    ['still looked for', { status: 'pending' as const }],
    ['bought by another refit', { refitOrderId: 'refit-other' }],
  ])('buys its own when they are %s', (_, more) => {
    underway(spare(2, more));
    expect(quoteRefit(need)).toMatchObject({ price: 400_000, onTheWay: [] });
  });

  it('gives them back when it is cancelled before work starts', async () => {
    underway(spare(3));
    const { order } = await orderRefit(saveRefitDesign(), need);
    await cancelCampaignRefitOrder(live().id, order!.id);
    expect(orders().map(({ quantity }) => quantity)).toEqual([1, 2]);
    for (const one of orders()) {
      expect(one.refitOrderId).toBeUndefined();
      expect(one.takenOver).toBeUndefined();
    }
    expect(removeAcquisitionRequest(orders()[1]!.id)).toMatchObject({
      applied: true,
    });
  });

  it('puts them into stores when they came in before it was cancelled', async () => {
    underway(spare(2));
    const { order } = await orderRefit(saveRefitDesign(), {
      ...need,
      parts: [...need.parts, { partId: 'gyro', value: 1 }],
    });
    // The gyro has not been found, so no work has started.
    campaignStore()
      .getState()
      .updateCampaign({
        shoppingList: {
          items: orders().map((one) =>
            one.partId === 'ppc' ? { ...one, status: 'delivered' } : one,
          ),
        },
      });
    await cancelCampaignRefitOrder(live().id, order!.id);
    expect(live().partsInventory).toMatchObject([
      { partId: 'ppc', quantity: 2 },
    ]);
    expect(orders()).toMatchObject([{ id: 'req-ppc', status: 'delivered' }]);
  });
});

it.each([
  ['the technician who is free', true],
  ['nobody when no technician is hired', false],
])('records %s with the order and in the save', async (_who, hired) => {
  if (hired)
    useCampaignRosterStore.setState((state) => ({
      pilots: [
        ...state.pilots,
        makeRosterPilot('mara', {
          primaryRole: CampaignPersonnelRole.MEK_TECH,
        }),
      ],
    }));
  await orderRefit();
  const technicianId = hired ? 'mara' : null;
  expect(live().refitOrders).toMatchObject([{ technicianId }]);
  expect(
    deserializeCampaignBody(
      JSON.parse(
        JSON.stringify(buildSerializedCampaign(live(), 'device', 1).body),
      ),
    ).refitOrders,
  ).toMatchObject([{ technicianId }]);
});

it('buys a ton of ammunition for a short bin, and stores what is left', async () => {
  const rounds = 'ammo-stores-0-ammo-lrm-20';
  await orderRefit(saveRefitDesign(), {
    ...WORK,
    parts: [
      {
        partId: 'ammo-lrm-20',
        value: 5_000,
        stock: {
          partId: rounds,
          name: 'LRM 20 Ammo Rounds',
          quantity: 1,
          soldBy: 6,
        },
      },
    ],
  });
  expect(live().refitOrders![0].price).toBe(30_000);
  expect(live().shoppingList?.items).toMatchObject([{ quantity: 6 }]);
  await workRefit();
  expect(live().partsInventory).toMatchObject([
    { partId: rounds, quantity: 5, source: 'refit' },
  ]);
});

it('puts the gyro it took off into stores when it is done, and not before', async () => {
  const gyro = {
    partId: 'standard-gyro-3-tons',
    partName: 'Standard Gyro (3 Tons)',
    quantity: 1,
  };
  await orderRefit(saveRefitDesign(), {
    ...WORK,
    toStores: [{ ...gyro, system: 'gyro', location: 'Center Torso' }],
  });
  await startRefit();
  expect(live().partsInventory ?? []).toEqual([]);
  await workRefit();
  save(0);
  expect(live().partsInventory).toMatchObject([gyro]);
  expect(JSON.stringify(readCampaign(live().id))).toContain(gyro.partId);
});

it('finishes with the ordered design after the library loses it', async () => {
  save(0);
  const design = saveRefitDesign();
  expect(await orderRefit(design)).toMatchObject({ applied: true });
  save(1);
  expect(getUnitRepository().delete(design.unitRef).success).toBe(true);
  await workRefit();
  save(2);
  expect((await armorInBattle()).left_arm).toBe(30);
});

it('refits a unit from a save older than stored designs', async () => {
  save(0);
  for (const table of ['construction', 'assignment'])
    getSQLiteService()
      .getDatabase()
      .prepare(`DELETE FROM campaign_unit_${table}`)
      .run();
  expect(await orderRefit()).toMatchObject({ applied: true });
  save(1);
  await workRefit();
  save(2);
  expect((await armorInBattle()).left_arm).toBe(30);
});

it('keeps the damage that was there before the refit', async () => {
  const before = { left_arm: 34, right_arm: 34 };
  campaignStore()
    .getState()
    .updateCampaign({
      unitMaxStates: {
        [UNIT]: {
          unitId: UNIT,
          maxArmorPerLocation: before,
          maxStructurePerLocation: { left_arm: 17 },
          maxAmmoPerBin: {},
        },
      },
      unitCombatStates: {
        [UNIT]: {
          ...createInitialCombatState({
            unitId: UNIT,
            armorPerLocation: { left_arm: 24, right_arm: 34 },
            structurePerLocation: { left_arm: 15 },
          }),
        },
      },
    });
  await orderRefit();
  await workRefit();
  const max = live().unitMaxStates![UNIT];
  const state = live().unitCombatStates[UNIT];
  expect(max.maxArmorPerLocation.left_arm).toBe(30);
  expect(state.currentArmorPerLocation.left_arm).toBe(20);
  expect(state.currentArmorPerLocation.right_arm).toBe(34);
  expect(state.currentStructurePerLocation.left_arm).toBe(15);
});

it('takes the refit back when the day is not saved', async () => {
  await orderRefit();
  // Only the day that finishes the refit is refused.
  const { getState, setState } = campaignStore();
  const { saveCampaign: accept } = getState();
  setState({
    saveCampaign: () =>
      live().refitOrders?.[0].status === 'completed'
        ? { committed: false, reason: 'Offline.' }
        : accept(),
  });
  await workRefit();
  expect(live().refitOrders?.[0].status).toBe('in-progress');
  expect(roster().units).toEqual([atlasUnit]);

  setState({ saveCampaign: accept });
  await workRefit();
  expect(roster().units[0].unitSource).toBe('custom');
});

it('closes an old order that never recorded a design, leaving the unit alone', async () => {
  save(0);
  await orderRefit();
  const { targetDesign: _dropped, ...old } = live().refitOrders![0];
  campaignStore()
    .getState()
    .updateCampaign({ refitOrders: [old] });
  save(1);
  const day = createRefitProcessor(campaignDayStores).process(
    live(),
    live().currentDate,
  );
  expect(day.campaign.refitOrders?.[0].status).toBe('cancelled');
  expect(day.events).toEqual([
    expect.objectContaining({
      severity: 'warning',
      description: expect.stringContaining('Order it again'),
    }),
  ]);
  campaignStore().getState().updateCampaign(day.campaign);
  save(2);
  expect((await armorInBattle()).left_arm).toBe(34);
});

/** One battle's result for the unit, as the finished battle reports it. */
function battleDamage(matchId: string): IAppliedCombatOutcome {
  const limits = live().unitMaxStates![UNIT];
  const sessionId = `player-1-${roster().units[0].unitRef}`;
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 5,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitManifest: { [sessionId]: { rosterUnitId: UNIT } },
    unitDeltas: [
      {
        unitId: sessionId,
        side: GameSide.Player,
        destroyed: false,
        finalStatus: UnitFinalStatus.Damaged,
        armorRemaining: { ...limits.maxArmorPerLocation, left_arm: 24 },
        internalsRemaining: { ...limits.maxStructurePerLocation },
        destroyedLocations: [],
        destroyedComponents: ['Medium Laser'],
        heatEnd: 0,
        ammoRemaining: { ...limits.maxAmmoPerBin },
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
    ],
    capturedAt: live().currentDate.toISOString(),
  };
}

it('carries a unit from battle damage through repair and refit to the next battle', async () => {
  const { getState } = campaignStore();
  getState().updateCampaign({
    options: { ...live().options, useAcquisitionSystem: true },
  });
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockResolvedValue(atlas as never);
  await ensureCampaignUnitMaxStates();
  expect(live().unitMaxStates?.[UNIT].maxArmorPerLocation.left_arm).toBe(34);
  save(0);

  const openTickets = () =>
    (live().repairQueue ?? []).filter(isActiveRepairTicket);
  getState().enqueueOutcome(battleDamage('match-1'));
  await getState().advanceDay();
  expect(openTickets().map((ticket) => ticket.kind)).toEqual([
    'armor',
    'component',
  ]);

  // Order exactly what the acquisitions page lists.
  for (const need of partsNeeded(
    live().repairQueue,
    live().partsInventory,
    live().shoppingList,
  ))
    addAcquisitionRequest({ ...need, availability: AvailabilityRating.A });
  for (let day = 0; day < 200 && openTickets().length > 0; day += 1)
    await getState().advanceDay();
  expect(openTickets()).toEqual([]);
  expect(live().unitCombatStates[UNIT]).toMatchObject({
    destroyedComponents: [],
    currentArmorPerLocation: { left_arm: 34 },
  });
  save(1);
  expect((await armorInBattle()).left_arm).toBe(34);

  expect((await orderRefit()).reason).toBeUndefined();
  await workRefit();
  save(2);
  expect((await armorInBattle()).left_arm).toBe(30);

  // Class C work without a refit kit.
  expect(live().unitMaintenance?.[UNIT]?.quality).toBe('C');

  // The refitted unit is damaged and repaired against its new design.
  getState().enqueueOutcome(battleDamage('match-2'));
  await getState().advanceDay();
  expect(
    openTickets().find((ticket) => ticket.kind === 'armor')?.pointsToRestore,
  ).toBe(6);
});

/** The refit's design with Clan lasers in both arms. */
function saveClanLaserDesign() {
  const inArm = (slots: (string | null)[]) =>
    slots.map((slot) =>
      slot === 'Medium Laser' ? 'ER Medium Laser (Clan)' : slot,
    );
  return saveRefitDesign({
    equipment: atlas.equipment.map((item) =>
      item.location.endsWith('_ARM')
        ? { ...item, id: 'clan-er-medium-laser' }
        : item,
    ),
    criticalSlots: {
      ...atlas.criticalSlots,
      LEFT_ARM: inArm(atlas.criticalSlots.LEFT_ARM),
      RIGHT_ARM: inArm(atlas.criticalSlots.RIGHT_ARM),
    },
  });
}

it.each([
  ['refuses a refit that has to buy a part the options leave out', 0, false],
  ['refuses when stores hold only some of those parts', 1, false],
  ['fits parts in stores that the campaign may not buy', 2, true],
])('%s', async (_name, inStock, applied) => {
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockResolvedValue(atlas as never);
  campaignStore()
    .getState()
    .updateCampaign({
      options: {
        ...live().options,
        partLimitsCount: true,
        useAcquisitionSystem: true,
        allowClanEquipment: false,
        techLevel: 3,
        limitByYear: false,
      },
      partsInventory: inStock
        ? [
            {
              inventoryId: 'lot-1',
              partId: 'clan-er-medium-laser',
              partName: 'ER Medium Laser (Clan)',
              quantity: inStock,
              source: 'acquisition',
              acquiredAt: '3025-01-01T00:00:00.000Z',
            },
          ]
        : [],
    });
  const laser = {
    partId: 'clan-er-medium-laser',
    value: 80_000,
    stock: {
      partId: 'clan-er-medium-laser',
      name: 'ER Medium Laser (Clan)',
      quantity: 1,
    },
  };
  const result = await orderRefit(saveClanLaserDesign(), {
    ...WORK,
    parts: [laser, laser],
  });
  expect(result.applied).toBe(applied);
  if (applied) return;
  expect(result.reason).toBe(
    "This refit needs parts the campaign cannot buy. ER Medium Laser (Clan) is a Clan part, and the campaign's options do not allow Clan equipment.",
  );
  expect(live().refitOrders ?? []).toEqual([]);
  expect(live().finances.balance.amount).toBe(FUNDS);
});

/** The refit's design: a pulse laser where the left arm had a medium laser. */
function savePulseLaserDesign() {
  return saveRefitDesign({
    equipment: atlas.equipment.map((item) =>
      item.location === 'LEFT_ARM'
        ? { ...item, id: 'medium-pulse-laser' }
        : item,
    ),
    criticalSlots: {
      ...atlas.criticalSlots,
      LEFT_ARM: atlas.criticalSlots.LEFT_ARM.map((slot) =>
        slot === 'Medium Laser' ? 'Medium Pulse Laser' : slot,
      ),
    },
  });
}

/** The weapons the unit brings to a battle launched now, by location. */
async function weaponsInBattle(): Promise<string> {
  const { playerAdapted } = await prepareBattle();
  return JSON.stringify(playerAdapted[0].weapons);
}

it('fights with the new weapon, and only the kept one is still damaged', async () => {
  jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockResolvedValue(atlas as never);
  save(0);
  expect(await weaponsInBattle()).not.toContain('medium-pulse-laser');

  const quote = quoteRefit(WORK)!;
  const { order, reason } = await commitRefitOrder({
    unitId: UNIT,
    work: WORK,
    targetConfiguration: current,
    saveDesign: async () => savePulseLaserDesign(),
  });
  expect(reason).toBeUndefined();
  expect(order).toMatchObject({
    status: 'in-progress',
    refitClass: 'class-c',
    estimatedCost: 200_000,
    estimatedHours: 20,
    price: quote.price,
  });

  // Both arm lasers were destroyed before the work finished.
  const parts = order!.targetDesign!.parts!;
  const arm = (name: string) =>
    parts.find(
      (part) => part.componentName === name && /left/i.test(part.location),
    )!;
  const left = arm('Medium Pulse Laser');
  const right = parts.find(
    (part) =>
      part.componentName === 'Medium Laser' && /right/i.test(part.location),
  )!;
  const destroyed = ({ location, slotIndex }: typeof left) => ({
    location,
    slot: slotIndex,
    componentType: 'weapon',
    name: 'Medium Laser',
    destroyedAt: 'match-0',
    hits: [
      {
        location,
        slotIndex,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'destroyed',
        destroyed: true,
      },
    ],
  });
  campaignStore()
    .getState()
    .updateCampaign({
      unitCombatStates: {
        [UNIT]: {
          ...createInitialCombatState({
            unitId: UNIT,
            armorPerLocation: {},
            structurePerLocation: {},
          }),
          destroyedComponents: [destroyed(left), destroyed(right)],
        },
      },
    });
  save(1);
  await workRefit();
  save(2);

  expect(live().refitOrders?.[0].status).toBe('completed');
  expect(await weaponsInBattle()).toContain('medium-pulse-laser');
  expect(
    live().unitCombatStates[UNIT].destroyedComponents.map((c) => c.location),
  ).toEqual([right.location]);
});

it('loads and finishes an order saved before loadouts were priced', async () => {
  save(0);
  const design = saveRefitDesign();
  const before: IRefitOrder = {
    id: 'refit-old',
    unitId: UNIT,
    targetConfiguration: target,
    refitClass: RefitClass.VariantUpgrade,
    estimatedCost: 255_000,
    estimatedHours: 60,
    hoursCompleted: 8,
    status: 'in-progress',
    createdAt: '3025-01-01T00:00:00.000Z',
    price: 255_000,
    targetDesign: {
      ...design,
      limits: {
        unitId: UNIT,
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
      },
    },
  };
  campaignStore()
    .getState()
    .updateCampaign({ refitOrders: [before] });
  save(1);
  const stored = readCampaign(live().id);
  expect(JSON.stringify(stored)).toContain('"estimatedHours":60');
  await workRefit();
  expect(live().refitOrders?.[0]).toMatchObject({
    status: 'completed',
    estimatedCost: 255_000,
    estimatedHours: 60,
    price: 255_000,
  });
});
