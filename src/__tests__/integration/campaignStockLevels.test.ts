/**
 * The stock level of each kind of part: what a Monday orders for stores, and
 * that a repair then takes it. Runs the real day processors.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { StockKind } from '@/types/campaign/CampaignOptions';
import type {
  IUnitMaxState,
  IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';

import { restockProcessor } from '@/lib/campaign/acquisition/autoLogistics';
import { partIdFor } from '@/lib/campaign/partIdentity';
import { createAcquisitionProcessor } from '@/lib/campaign/processors/acquisitionProcessor';
import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { Money } from '@/types/campaign/Money';

const acquisitionProcessor = createAcquisitionProcessor();

const MONDAY = new Date('3025-01-03T00:00:00.000Z');
const ENGINE = 'Engine 200 Fusion (50 Tons)';

const KINDS: readonly StockKind[] = [
  'HeatSink',
  'MekHead',
  'MekLocation',
  'NonRepairableLocation',
  'Armor',
  'Ammunition',
  'Actuator',
  'JumpJet',
  'Engine',
  'Weapon',
  'Gyro',
  'HeadComponent',
  'Other',
];

/** Every level at 0 but the ones named. */
const levels = (named: Partial<Record<StockKind, number>>) =>
  Object.fromEntries(
    KINDS.map((kind) => [`restock${kind}Percent`, named[kind] ?? 0]),
  );

const mounted = (
  componentType: IUnitMountedPart['componentType'],
  componentName: string,
  slotIndex: number,
): IUnitMountedPart => ({
  location: 'center_torso',
  slotIndex,
  slotCount: 1,
  componentType,
  componentName,
});

const mech = (unitId: string): IUnitMaxState => ({
  unitId,
  maxArmorPerLocation: { center_torso: 20 },
  maxStructurePerLocation: { head: 3, center_torso: 16, left_arm: 6 },
  maxAmmoPerBin: { 'lt-1-ammo-lrm-20': 6 },
  newPrice: { cBills: 1, enginePart: ENGINE },
  mountedParts: [
    mounted('engine', 'Fusion Engine', 0),
    mounted('engine', 'Fusion Engine', 1),
    mounted('gyro', 'Gyro', 2),
    mounted('gyro', 'Gyro', 3),
    mounted('sensor', 'Sensors', 4),
    mounted('sensor', 'Sensors', 5),
    mounted('cockpit', 'Cockpit', 6),
    mounted('weapon', 'Medium Laser', 7),
    mounted('weapon', 'Medium Laser', 8),
    mounted('heat_sink', 'Heat Sink', 9),
    mounted('jump_jet', 'Jump Jet', 10),
    mounted('actuator', 'Hand Actuator', 11),
    mounted('equipment', 'ISMASC', 12),
  ],
});

const tank: IUnitMaxState = {
  unitId: 'tank',
  maxArmorPerLocation: {},
  maxStructurePerLocation: { front: 4 },
  maxAmmoPerBin: {},
};

const live = (): ICampaign => campaignStore().getState().campaign!;

function seed(
  options: Partial<ICampaign['options']>,
  units: readonly IUnitMaxState[],
  updates: Partial<ICampaign> = {},
): ICampaign {
  const store = campaignStore();
  store.getState().createCampaign('Stock', 'mercenary');
  const root = live().forces.get(live().rootForceId)!;
  store.getState().updateCampaign({
    currentDate: MONDAY,
    forces: new Map([
      [root.id, { ...root, unitIds: units.map(({ unitId }) => unitId) }],
    ]),
    options: { ...live().options, restockParts: true, ...options },
    finances: { transactions: [], balance: new Money(50_000_000) },
    unitMaxStates: Object.fromEntries(units.map((one) => [one.unitId, one])),
    ...updates,
  });
  return live();
}

const restock = (campaign: ICampaign) =>
  restockProcessor.process(campaign, MONDAY);

const ordered = (campaign: ICampaign) =>
  Object.fromEntries(
    (restock(campaign).campaign.shoppingList?.items ?? []).map(
      ({ partId, quantity }) => [partId, quantity],
    ),
  );

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

// Two 'Mechs and a tank, so each count is over all units.
const COMPANY = [mech('unit-1'), mech('unit-2'), tank];

it.each<[StockKind, Record<string, number>]>([
  ['Armor', { 'standard-armor-pt': 40 }],
  ['Ammunition', { 'ammo-lt-1-ammo-lrm-20': 12 }],
  ['HeatSink', { 'Heat Sink': 2 }],
  ['Weapon', { 'Medium Laser': 4 }],
  ['JumpJet', { 'Jump Jet': 2 }],
  ['Actuator', { 'Hand Actuator': 2 }],
  ['HeadComponent', { Sensors: 2, Cockpit: 2 }],
  ['Engine', { [ENGINE]: 2 }],
  ['Gyro', { Gyro: 2 }],
  ['MekHead', { 'internal-structure-head': 6 }],
  ['MekLocation', { 'internal-structure-left_arm': 12 }],
  [
    'NonRepairableLocation',
    {
      'internal-structure-center_torso': 32,
      'internal-structure-front': 4,
    },
  ],
  ['Other', { ISMASC: 2 }],
])('keeps %s at its own level', (kind, parts) => {
  const campaign = seed(levels({ [kind]: 100 }), COMPANY);
  expect(ordered(campaign)).toEqual(
    Object.fromEntries(
      Object.entries(parts).map(([part, count]) => [partIdFor(part), count]),
    ),
  );
});

it('rounds a share up over all units and orders nothing at 0', () => {
  expect(ordered(seed(levels({}), COMPANY))).toEqual({});
  // A quarter of the 6 gyros and lasers of three units, not of each unit.
  const three = [mech('unit-1'), mech('unit-2'), mech('unit-3')];
  expect(ordered(seed(levels({ Weapon: 25, Gyro: 25 }), three))).toEqual({
    'medium-laser': 2,
    gyro: 1,
  });
});

it('counts spares in stores and on order', () => {
  const campaign = seed(levels({ Weapon: 100 }), COMPANY, {
    partsInventory: [
      {
        inventoryId: 'spare',
        partId: 'Medium Laser',
        partName: 'Medium Laser',
        quantity: 1,
        source: 'manual',
        acquiredAt: MONDAY.toISOString(),
      },
    ],
    shoppingList: {
      items: [
        {
          id: 'earlier',
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 1,
          availability: 'D',
          isConsumable: false,
          status: 'pending',
          attempts: 0,
        },
      ],
    } as ICampaign['shoppingList'],
  });
  expect(restock(campaign).campaign.shoppingList?.items[1]?.quantity).toBe(2);
});

it('a repair takes a weapon the restock ordered', () => {
  const unit = mech('unit-1');
  let next = restock(seed(levels({ Weapon: 50 }), [unit])).campaign;
  expect(next.shoppingList?.items).toHaveLength(1);
  const day = (n: number) => new Date(MONDAY.getTime() + n * 86_400_000);
  for (let n = 1; n <= 200; n += 1)
    next = acquisitionProcessor.process(next, day(n), () => 0.99).campaign;
  expect(next.partsInventory).toHaveLength(1);
  const repairQueue = buildTicketsFromUnitState({
    state: {
      unitId: unit.unitId,
      currentArmorPerLocation: {},
      currentStructurePerLocation: {},
      destroyedLocations: [],
      destroyedComponents: [
        {
          location: 'center_torso',
          slot: 7,
          componentType: 'weapon',
          name: 'Medium Laser',
          destroyedAt: 'match-1',
        },
      ],
      heatEnd: 0,
      ammoRemaining: {},
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: null,
    },
    maxState: unit,
    matchId: 'match-1',
    createdAt: MONDAY.toISOString(),
  });
  next = { ...next, repairQueue };
  for (let n = 201; n <= 203; n += 1)
    next = repairProgressProcessor.process(next, day(n)).campaign;
  expect(next.repairQueue?.[0]?.status ?? 'completed').toBe('completed');
  expect(next.partsInventory).toEqual([]);
});

/** A unit whose own price list prices its gyro and armor. */
const priced = (unitId: string, gyro: number): IUnitMaxState => ({
  ...mech(unitId),
  newPrice: { cBills: 1, partPrices: { gyro, 'standard-armor': 500 } },
});

it('prices a spare by the dearest unit that carries it', () => {
  const units = [priced('light', 200_000), priced('heavy', 300_000)];
  const campaign = seed(levels({ Gyro: 100 }), units);
  const { items } = restock(campaign).campaign.shoppingList!;
  expect(items).toMatchObject([{ partId: 'gyro', price: 600_000 }]);
  expect(Object.keys(items[0]!)).not.toContain('carriers');
});

it('leaves an older save as it was', () => {
  const units = [priced('light', 200_000), mech('unit-2')];
  const seeded = seed({ restockLevelPercent: 50 }, units);
  const options = Object.fromEntries(
    Object.entries(seeded.options).filter(
      ([key]) =>
        key === 'restockLevelPercent' || !/^restock\w+Percent$/.test(key),
    ),
  ) as ICampaign['options'];
  const { campaign, events } = restock({ ...seeded, options });
  // Rounds only: armor priced by the unit still waits for a repair.
  expect(campaign.shoppingList?.items).toMatchObject([
    { partId: 'ammo-lt-1-ammo-lrm-20', quantity: 6 },
  ]);
  expect(events.map(({ description }) => description)).toEqual([
    expect.stringContaining('Could not restock 20 Armor Points.'),
    'Ordered 6 LRM 20 Ammo, Left Torso for stores',
  ]);
});
