/** A refit's class, time and parts, worked out by hand from MekHQ's rules. */
import type { UnitState } from '@/unit-editor/unitState';

import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { RefitClass } from '@/types/campaign/Refit';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { createHeatSinkEquipmentList } from '@/utils/equipment/heatSinkEquipmentUtils';

import { orderedPartPrice } from '../../repair/supplyPrice';
import { refitPartsCost } from '../refitParts';
import { refitPartLimits } from '../refitPipeline';
import { refitSupply, takeFromStores } from '../refitStores';
import { refitWork } from '../refitWork';

type Item = UnitState['equipment'][number];

const mount = (
  id: string,
  name: string,
  location: MechLocation,
  slot: number,
  more: Partial<Item> = {},
): Item => ({
  ...createMountedEquipment(
    {
      id,
      name,
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 1,
      criticalSlots: 1,
      heat: 3,
      techBase: TechBase.INNER_SPHERE,
    } as IEquipmentItem,
    `${id}-${location}-${slot}`,
  ),
  location,
  slots: [slot],
  ...more,
});

const { LEFT_ARM, RIGHT_ARM, RIGHT_TORSO } = MechLocation;
const left = mount('medium-laser', 'Medium Laser', LEFT_ARM, 4);
const right = mount('medium-laser', 'Medium Laser', RIGHT_ARM, 4);
const ppc = (location: MechLocation) => mount('ppc', 'PPC', location, 5);

/** 50 tons, a 250 standard fusion engine with ten single heat sinks in it. */
const base: UnitState = {
  ...createDefaultUnitState({
    id: 'unit',
    name: 'Test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 5,
  }),
  heatSinkCount: 10,
  heatSinkType: HeatSinkType.SINGLE,
  equipment: [left, right],
};
const armor = (changes: Partial<Record<MechLocation, number>>) => ({
  armorAllocation: {
    ...base.armorAllocation,
    ...Object.fromEntries(
      Object.entries(changes).map(([place, points]) => [
        place,
        base.armorAllocation[place] + points,
      ]),
    ),
  },
});

const cost = (work: ReturnType<typeof refitWork>) =>
  refitPartsCost(createDefaultCampaignOptions(), work);

it.each<
  [string, Partial<UnitState>, RefitClass, number, number, string | RegExp]
>([
  [
    'takes a weapon off',
    { equipment: [right] },
    RefitClass.A,
    4,
    0,
    'Removing components',
  ],
  [
    'swaps a weapon in the same arm',
    { equipment: [ppc(LEFT_ARM), right] },
    RefitClass.B,
    12,
    200_000,
    'Adding PPC to the Left Arm, where something was removed',
  ],
  [
    'adds a weapon where nothing came out',
    { equipment: [left, right, ppc(RIGHT_TORSO)] },
    RefitClass.C,
    10,
    200_000,
    'Adding PPC to the Right Torso, where nothing was removed',
  ],
  [
    'moves a weapon',
    {
      equipment: [{ ...left, location: RIGHT_TORSO, slots: [0] }, right],
    },
    RefitClass.C,
    10,
    0,
    'Moving Medium Laser from the Left Arm to the Right Torso',
  ],
  [
    'turns a weapon',
    { equipment: [{ ...left, isRearMounted: true }, right] },
    RefitClass.B,
    6,
    0,
    'Changing the facing of Medium Laser in the Left Arm',
  ],
  [
    'fits an item across two locations',
    {
      equipment: [
        left,
        right,
        {
          ...ppc(RIGHT_TORSO),
          splitSlots: { location: RIGHT_ARM, slots: [6] },
        },
      ],
    },
    RefitClass.D,
    16,
    200_000,
    'Adding PPC, which takes slots in more than one location',
  ],
  [
    'adds two points of standard armor',
    armor({ [LEFT_ARM]: 2 }),
    RefitClass.A,
    1,
    1_250,
    'Changing armor',
  ],
  [
    'moves armor between arms',
    armor({ [LEFT_ARM]: 2, [RIGHT_ARM]: -2 }),
    RefitClass.A,
    1,
    0,
    'Changing armor',
  ],
  [
    'adds a heat sink outside the engine',
    {
      heatSinkCount: 11,
      equipment: [
        left,
        right,
        ...createHeatSinkEquipmentList(HeatSinkType.SINGLE, 1).map((sink) => ({
          ...sink,
          location: RIGHT_TORSO,
          slots: [0],
        })),
      ],
    },
    RefitClass.C,
    8,
    2_000,
    /^Adding .*Heat Sink.* to the Right Torso, where nothing was removed$/,
  ],
  [
    'changes the heat sinks in the engine',
    { heatSinkType: HeatSinkType.DOUBLE_IS },
    RefitClass.B,
    90,
    60_000,
    'Changing the heat sinks built into the engine',
  ],
  [
    'removes a hand',
    { armActuators: { [LEFT_ARM]: { lowerArm: true, hand: false } } },
    RefitClass.A,
    3,
    0,
    'Removing components',
  ],
  [
    'fits CASE',
    { equipment: [left, right, mount('case', 'CASE', RIGHT_TORSO, 0)] },
    RefitClass.D,
    8,
    0,
    'Adding CASE to the Right Torso, which had none',
  ],
  [
    'changes the gyro',
    { gyroType: GyroType.COMPACT },
    RefitClass.D,
    54,
    // Half as heavy again as the standard gyro's three tons, 400,000 a ton.
    1_800_000,
    'Changing the gyro',
  ],
  [
    'changes the engine',
    { engineRating: 300 },
    RefitClass.E,
    108,
    1_000_000,
    'Changing the engine type or rating',
  ],
  [
    'changes the cockpit',
    { cockpitType: CockpitType.SMALL },
    RefitClass.E,
    90,
    175_000,
    'Changing the cockpit',
  ],
  [
    'changes the frame, and with the head its sensors and life support',
    { internalStructureType: InternalStructureType.ENDO_STEEL_IS },
    RefitClass.F,
    440,
    294_000,
    'Changing the internal structure',
  ],
])('%s', (_name, patch, refitClass, hours, price, reason) => {
  const work = refitWork(base, { ...base, ...patch });
  expect({
    refitClass: work.refitClass,
    hours: work.hours,
    cost: cost(work),
  }).toEqual({ refitClass, hours, cost: price });
  expect(work.reasons[0]?.text).toEqual(
    typeof reason === 'string' ? reason : expect.stringMatching(reason),
  );
});

it('fits a hand to an arm that lacked one', () => {
  const work = refitWork(
    {
      ...base,
      armActuators: { [LEFT_ARM]: { lowerArm: true, hand: false } },
    },
    base,
  );
  expect(work).toMatchObject({ refitClass: RefitClass.C, hours: 8 });
  expect(cost(work)).toBe(4_000);
  expect(work.reasons.map(({ text }) => text)).toEqual([
    'Adding Hand Actuator to the Left Arm, where nothing was removed',
  ]);
});

it('takes the class of the biggest change and the time of all of them', () => {
  const work = refitWork(base, {
    ...base,
    ...armor({ [LEFT_ARM]: 2 }),
    equipment: [right, ppc(RIGHT_TORSO)],
  });
  expect(work.refitClass).toBe(RefitClass.C);
  // (120 off + 120 on + 10 for armor) x 5, in whole hours.
  expect(work.hours).toBe(21);
  expect(work.reasons.map((step) => step.refitClass)).toEqual([
    RefitClass.C,
    RefitClass.A,
    RefitClass.A,
  ]);
});

it.each<[string, Partial<UnitState>]>([
  ['nothing', {}],
  ['quirks', { quirks: ['easy_maintain'] }],
  ['slots inside a location', { equipment: [{ ...left, slots: [7] }, right] }],
])('finds no work in a change of %s', (_name, patch) => {
  expect(refitWork(base, { ...base, ...patch })).toMatchObject({
    refitClass: undefined,
    reasons: [],
    hours: 0,
    parts: [],
  });
});

describe('an Omni unit', () => {
  const pod = { isOmniPodMounted: true };
  const omni = {
    ...base,
    isOmni: true,
    equipment: [{ ...left, ...pod }, right],
  };

  it('swaps pods in half an hour for each location', () => {
    const work = refitWork(omni, {
      ...omni,
      equipment: [{ ...ppc(LEFT_ARM), ...pod }, right],
    });
    expect(work).toMatchObject({
      refitClass: RefitClass.Omni,
      hours: 1,
      reasons: [{ text: 'In the Left Arm: Medium Laser becomes PPC' }],
    });
    expect(cost(work)).toBe(250_000);
  });

  it('needs a factory once a fixed part changes', () => {
    const work = refitWork(omni, { ...omni, ...armor({ [LEFT_ARM]: -1 }) });
    expect(work.refitClass).toBe(RefitClass.F);
    expect(work.reasons[0].text).toBe(
      'Altering the fixed components of an Omni unit',
    );
  });
});

describe('the part limits', () => {
  const refusal = (
    after: Partial<UnitState>,
    options: Partial<ReturnType<typeof createDefaultCampaignOptions>> = {},
    year = 3025,
  ) => {
    const work = refitWork(base, { ...base, ...after });
    return refitPartLimits(
      {
        campaignType: CampaignType.MERCENARY,
        factionId: 'mercenary',
        currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
        options: {
          ...createDefaultCampaignOptions(),
          useAcquisitionSystem: true,
          ...options,
        },
      },
      work.parts,
      work.systems,
    )[0];
  };

  // Engine.java LIGHT_FUSION_TA: built from 3062, common from 3067. A level that
  // changes with the year is Advanced until then (ITechnology.java:133-165).
  it('follow the year in the level of a system, with that option', () => {
    const light = { engineType: EngineType.LIGHT };
    const variable = { variableTechLevel: true, limitByYear: false };
    const standard = { ...variable, techLevel: 1 };
    expect(refusal(light, standard, 3064)).toMatch(/technology level/);
    expect(refusal(light, { ...standard, techLevel: 2 }, 3064)).toBeUndefined();
    expect(refusal(light, standard, 3067)).toBeUndefined();
    expect(
      refusal(light, { ...standard, variableTechLevel: false }, 3064),
    ).toBeUndefined();
  });

  it.each([
    ['cockpit', { cockpitType: CockpitType.SMALL }, 3060],
    ['gyro', { gyroType: GyroType.XL }, 3080],
    ['engine', { engineType: EngineType.LIGHT }, 3070],
    [
      'structure',
      { internalStructureType: InternalStructureType.COMPOSITE },
      3070,
    ],
    [
      'armor',
      {
        armorType: ArmorTypeEnum.LIGHT_FERRO,
        ...armor({ [MechLocation.CENTER_TORSO]: 20 }),
      },
      3075,
    ],
  ])('refuses a %s nobody makes yet', (_, after, later) => {
    expect(refusal(after)).toMatch(/is not made before 30\d\d/);
    expect(refusal(after, {}, later)).toBeUndefined();
    expect(refusal(after, { limitByYear: false })).toBeUndefined();
    expect(refusal(after, { useAcquisitionSystem: false })).toBeUndefined();
  });

  it('refuses a Clan engine where Clan equipment is closed', () => {
    const after = { engineType: EngineType.XL_CLAN };
    expect(refusal(after, { allowClanEquipment: false })).toMatch(/Clan part/);
    expect(refusal(after)).toBeUndefined();
  });

  it('asks about new equipment, once a part', () => {
    const after = {
      equipment: [
        mount('er-medium-laser', 'ER Medium Laser', LEFT_ARM, 1),
        mount('er-medium-laser', 'ER Medium Laser', RIGHT_ARM, 1),
      ],
    };
    expect(refusal(after)).toMatch(
      /^ER Medium Laser is not made before 30\d\d/,
    );
    expect(refusal(after, { limitByYear: false })).toBeUndefined();
  });

  it('asks nothing about systems that stay', () => {
    const strict = { techLevel: 0, allowClanEquipment: false };
    expect(refusal({ equipment: [] }, strict, 2500)).toBeUndefined();
  });
});

describe('parts from stores', () => {
  const lot = (partId: string, quantity: number) => ({
    inventoryId: `lot-${partId}`,
    partId,
    partName: partId,
    quantity,
    source: 'salvage' as const,
    acquiredAt: '3025-01-01T00:00:00.000Z',
  });
  const supply = (
    after: Partial<UnitState>,
    ...stored: ReturnType<typeof lot>[]
  ) => {
    const { parts } = refitWork(base, { ...base, ...after });
    return { parts, ...refitSupply(parts, stored) };
  };
  const ppcs = { equipment: [ppc(LEFT_ARM), ppc(RIGHT_ARM)] };

  it('are used before any is bought', () => {
    const { parts, toBuy, fromStores } = supply(
      ppcs,
      lot('unit-9::PPC', 1),
      lot('medium-laser', 4),
    );
    expect(parts).toHaveLength(2);
    expect(toBuy).toEqual([parts[1]]);
    expect(fromStores).toEqual([{ partId: 'ppc', name: 'PPC', quantity: 1 }]);
    expect(supply(ppcs).toBuy).toEqual(parts);
  });

  // Refit.java:1273-1290 and Armor.java:150-153: five tons a lot.
  it('cover part of the armor, and the rest is bought in lots of five tons', () => {
    const points = armor({ [MechLocation.CENTER_TORSO]: 20 });
    const { toBuy, fromStores, leftOver } = supply(
      points,
      lot('standard-armor-pt', 5),
    );
    expect(toBuy).toMatchObject([{ value: 50_000, stock: { quantity: 80 } }]);
    expect(fromStores[0]).toMatchObject({ quantity: 5 });
    expect(leftOver).toEqual([
      { partId: 'standard-armor', partName: 'Armor Points', quantity: 65 },
    ]);
    // Nothing is bought, and so nothing left, where stores hold enough.
    expect(supply(points, lot('standard-armor-pt', 20))).toMatchObject({
      toBuy: [],
      leftOver: [],
    });
  });

  it('are armor of another type only for a unit with that type', () => {
    const light = {
      ...armor({ [MechLocation.CENTER_TORSO]: 20 }),
      armorType: ArmorTypeEnum.LIGHT_FERRO,
    };
    const { parts, toBuy, leftOver } = supply(light);
    const needed = parts[0]!.stock!.quantity;
    const lots = Math.ceil(needed / 85);
    // 16.96 points a ton make 85 of five tons, at 15,000 a ton.
    expect(toBuy).toMatchObject([{ stock: { quantity: 85 * lots } }]);
    expect(toBuy[0]!.value).toBeCloseTo(75_000 * lots);
    expect(leftOver[0]?.quantity).toBe(85 * lots - needed);
    expect(
      supply(light, lot('Light Ferro-Fibrous Armor Points', 500)).toBuy,
    ).toEqual([]);
  });

  it('must fit: armor of the type, an engine of the rating and tons', () => {
    const points = armor({ [MechLocation.CENTER_TORSO]: 20 });
    expect(
      supply(
        { ...points, armorType: ArmorTypeEnum.LIGHT_FERRO },
        lot('standard-armor-pt', 500),
      ).fromStores,
    ).toEqual([]);
    const xl = { engineType: EngineType.XL_IS };
    expect(supply(xl, lot('Engine 250 XL (50 Tons)', 1)).toBuy).toEqual([]);
    for (const other of [
      'Engine 250 XL (75 Tons)',
      'Engine 250 Fusion (50 Tons)',
      'Engine',
    ])
      expect(supply(xl, lot(other, 1)).fromStores).toEqual([]);
  });

  it('include an actuator that says it came off a unit of this weight', () => {
    const noHand: Partial<UnitState> = {
      armActuators: { [LEFT_ARM]: { lowerArm: true, hand: false } } as never,
    };
    const fitHand = (...stored: ReturnType<typeof lot>[]) =>
      refitSupply(refitWork({ ...base, ...noHand }, base).parts, stored)
        .fromStores;
    const hand = (unitTonnage?: number) => ({
      ...lot('hand-actuator', 1),
      ...(unitTonnage !== undefined && { unitTonnage }),
    });
    const fromStores = fitHand(hand(50));
    expect(fromStores).toMatchObject([{ partId: 'hand-actuator-50-tons' }]);
    // The lot of that weight is the one taken.
    const other = { ...hand(55), inventoryId: 'heavier' };
    expect(takeFromStores([other, hand(50)], fromStores)).toEqual({
      inventory: [other],
      lots: [hand(50)],
    });
    expect(fitHand(hand(55))).toEqual([]);
    // Saved before lots recorded a weight.
    expect(fitHand(hand())).toEqual([]);
  });

  it('include rounds of the same ammunition, whatever bin held them', () => {
    const bin = mount('ammo-lrm-20', 'LRM 20 Ammo', RIGHT_TORSO, 1, {
      category: EquipmentCategory.AMMUNITION,
    });
    const after = { equipment: [bin] };
    const rounds = (partId: string, quantity: number) =>
      supply(after, lot(partId, quantity));
    const { fromStores, toBuy, parts } = rounds('ammo-ct-3-ammo-lrm-20', 4);
    expect(fromStores).toMatchObject([{ quantity: 4 }]);
    // Two are missing of a ton's 6, and only whole tons are sold.
    expect(toBuy).toMatchObject([
      { value: parts[0].value, stock: { quantity: 6 } },
    ]);
    expect(rounds('ammo-ct-3-ammo-lrm-20', 10).toBuy).toEqual([]);
    expect(rounds('ammo-ct-3-ammo-lrm-15', 10).fromStores).toEqual([]);
  });

  it('leave ammunition to buy in whole tons, the rest for stores', () => {
    const bin = (location: MechLocation, weight: number) =>
      mount('ammo-lrm-20', 'LRM 20 Ammo', location, 1, {
        category: EquipmentCategory.AMMUNITION,
        weight,
      });
    const bins = {
      equipment: [bin(LEFT_ARM, 1), bin(RIGHT_ARM, 1), bin(RIGHT_TORSO, 0.5)],
    };
    const ton = refitWork(base, { ...base, equipment: [bin(LEFT_ARM, 1)] })
      .parts[0].value;
    // 15 rounds in three bins, 6 a ton: one order of three tons.
    const none = supply(bins);
    expect(none.toBuy).toMatchObject([
      { value: 3 * ton, stock: { quantity: 18 } },
    ]);
    expect(none.leftOver).toEqual([
      {
        partId: 'ammo-stores-0-ammo-lrm-20',
        partName: 'LRM 20 Ammo Rounds',
        quantity: 3,
      },
    ]);
    // 3 in stores leave exactly two tons.
    const some = supply(bins, lot('ammo-stores-0-ammo-lrm-20', 3));
    expect(some.toBuy).toMatchObject([
      { value: 2 * ton, stock: { quantity: 12 } },
    ]);
    expect(some.leftOver).toEqual([]);
  });

  it('never a gyro that does not say what it fits', () => {
    expect(
      supply({ gyroType: GyroType.XL }, lot('gyro', 3)).fromStores,
    ).toEqual([]);
  });
});

// AmmoType.java:6649-6671: a half bin is 100 rounds for 500 C-bills, a full
// one 200 for 1,000.
it.each([
  ['machine-gun-ammo-half', 0.5, 100, 500],
  ['mg-ammo', 1, 200, 1_000],
] as const)(
  'buys the rounds of %s as the shop sells them',
  (id, weight, rounds, price) => {
    const bin = mount(id, 'Machine Gun Ammo', RIGHT_TORSO, 1, {
      category: EquipmentCategory.AMMUNITION,
      weight,
    });
    const work = refitWork(base, { ...base, equipment: [left, right, bin] });
    const { stock } = work.parts[0]!;
    expect(stock?.quantity).toBe(rounds);
    expect(cost(work)).toBe(price);
    expect(
      orderedPartPrice(
        createDefaultCampaignOptions(),
        `ammo-stores-0-${id}`,
        rounds,
      ),
    ).toBe(price);
  },
);
