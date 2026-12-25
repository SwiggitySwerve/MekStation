/** What a refit takes off, where it goes, and which later refit can use it. */
import type {
  IDestroyedComponent,
  IUnitCombatState,
} from '@/types/campaign/UnitCombatState';
import type { UnitState } from '@/unit-editor/unitState';

import { PartQuality } from '@/types/campaign/quality/PartQuality';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { createDefaultUnitState } from '@/unit-editor/unitState';

import { addInventoryItem } from '../../partsInventory';
import { listPrice } from '../../repair/supplyPrice';
import { refitSupply } from '../refitStores';
import { sparesForStores } from '../refitTakenOff';
import { refitWork } from '../refitWork';

/** 50 tons, engine 250. */
const base: UnitState = createDefaultUnitState({
  id: 'unit',
  name: 'Test',
  tonnage: 50,
  techBase: TechBase.INNER_SPHERE,
  walkMP: 5,
});
const NEW = {
  gyroType: GyroType.XL,
  cockpitType: CockpitType.SMALL,
  internalStructureType: InternalStructureType.ENDO_STEEL_IS,
};

/** The lots a finished refit puts into stores. */
const stored = (
  before: UnitState,
  after: UnitState,
  state?: Partial<IUnitCombatState>,
) =>
  sparesForStores(
    { id: 'refit-1', toStores: refitWork(before, after).toStores },
    {
      state: state as IUnitCombatState | undefined,
      limits: undefined,
      quality: PartQuality.C,
      date: new Date('3025-01-01T00:00:00.000Z'),
    },
  );
const names = (...args: Parameters<typeof stored>) =>
  stored(...args).map(({ partName }) => partName);

it('keeps the gyro, the cockpit and every frame but the center torso', () => {
  expect(names(base, { ...base, ...NEW })).toEqual([
    'Standard Gyro (3 Tons)',
    'Standard Cockpit',
    ...['Head', 'Left Torso', 'Right Torso', 'Left Arm', 'Right Arm'].map(
      (place) => `${place} Frame (50 Tons, Standard)`,
    ),
    'Left Leg Frame (50 Tons, Standard)',
    'Right Leg Frame (50 Tons, Standard)',
  ]);
});

it('lets the way back use them, and buys only the center torso', () => {
  const changed = { ...base, ...NEW };
  const { toBuy, fromStores } = refitSupply(
    refitWork(changed, base).parts,
    stored(base, changed),
  );
  expect(fromStores).toHaveLength(9);
  expect(toBuy.map(({ partId }) => partId)).toEqual([
    // A new head's own two, which stores never hold.
    'sensors',
    'life support',
    'internal-structure-center-torso',
  ]);
});

it.each<[string, Partial<UnitState>, Partial<UnitState>]>([
  [
    'a gyro of other tons',
    { engineRating: 200 },
    { engineRating: 200, gyroType: GyroType.XL },
  ],
  [
    'a frame of another weight',
    { tonnage: 55 },
    { tonnage: 55, internalStructureType: InternalStructureType.COMPOSITE },
  ],
  [
    'a frame with other myomer',
    { enhancement: MovementEnhancementType.TSM },
    {
      enhancement: MovementEnhancementType.TSM,
      internalStructureType: InternalStructureType.COMPOSITE,
    },
  ],
])('does not fit %s', (_, wanted, now) => {
  const lots = stored(base, {
    ...base,
    gyroType: GyroType.XL,
    internalStructureType: InternalStructureType.COMPOSITE,
  });
  expect(lots.length).toBeGreaterThan(1);
  const { parts } = refitWork({ ...base, ...now }, { ...base, ...wanted });
  expect(parts.length).toBeGreaterThan(0);
  expect(refitSupply(parts, lots).fromStores).toEqual([]);
});

it('keeps nothing that is damaged, and no limb with a bad hip or shoulder', () => {
  const component = (location: string, name: string) => ({
    location,
    name,
    slot: 0,
    componentType: name.toLowerCase(),
    destroyedAt: '3025-01-01',
  });
  expect(
    names(
      base,
      { ...base, ...NEW },
      {
        destroyedComponents: [
          component('CENTER_TORSO', 'Gyro'),
          component('HEAD', 'Cockpit'),
          component('LEFT_LEG', 'Hip'),
        ],
        destroyedLocations: ['right_arm'],
        currentStructurePerLocation: { left_arm: 8, right_torso: 11 },
      },
    ),
  ).toEqual(
    ['Head', 'Left Torso', 'Left Arm', 'Right Leg'].map(
      (place) => `${place} Frame (50 Tons, Standard)`,
    ),
  );
});

it('is worth its own price, not a flat rate', () => {
  const lots = stored(base, { ...base, ...NEW });
  const price = (name: string) =>
    listPrice(
      'component',
      lots.find(({ partName }) => partName.startsWith(name))!.partId,
    );
  expect(price('Standard Gyro')).toBe(900_000);
  expect(price('Standard Cockpit')).toBe(200_000);
  // A tenth of 50 tons of structure at 400 and muscle at 2,000.
  expect(price('Left Arm')).toBe(12_000);
});

describe('weapons, heat sinks, actuators and the engine', () => {
  const { LEFT_ARM, RIGHT_ARM, RIGHT_TORSO } = MechLocation;
  const item = (
    id: string,
    location: MechLocation,
    slot: number,
    category = EquipmentCategory.ENERGY_WEAPON,
  ): UnitState['equipment'][number] => ({
    ...createMountedEquipment(
      {
        id,
        name: id,
        category,
        weight: 1,
        criticalSlots: 1,
        heat: 3,
        techBase: TechBase.INNER_SPHERE,
      } as IEquipmentItem,
      `${id}-${location}-${slot}`,
    ),
    location,
    slots: [slot],
  });
  const armed: UnitState = {
    ...base,
    equipment: [
      item('medium-laser', LEFT_ARM, 4),
      item('medium-laser', RIGHT_ARM, 4),
      item('medium-laser', RIGHT_ARM, 5),
      item('ac-5-ammo', RIGHT_TORSO, 0, EquipmentCategory.AMMUNITION),
    ],
  };
  const bare: UnitState = { ...armed, equipment: [] };
  const counts = (...args: Parameters<typeof stored>) =>
    Object.fromEntries(
      stored(...args).map(({ partId, quantity }) => [partId, quantity]),
    );
  const laser = (location: string, slot: number) => ({
    location,
    slot,
    name: 'Medium Laser',
    componentType: 'weapon',
    destroyedAt: 'm1',
  });

  it('counts equal weapons in one lot, and adds it once', () => {
    const lots = stored(armed, bare);
    expect(lots).toMatchObject([
      { partId: 'medium-laser', quantity: 3, unitTonnage: 50, quality: 'C' },
    ]);
    const twice = [...lots, ...lots].reduce<
      ReturnType<typeof addInventoryItem>
    >((stock, lot) => addInventoryItem(stock, lot), []);
    expect(twice).toEqual(lots);
  });

  it('keeps nothing that only moves to another place', () => {
    const moved = armed.equipment.map((one, index) =>
      index === 0 ? { ...one, location: RIGHT_TORSO } : one,
    );
    expect(stored(armed, { ...armed, equipment: moved })).toEqual([]);
  });

  it('leaves out one weapon for each one shot up, and a lost arm', () => {
    expect(
      counts(armed, bare, { destroyedComponents: [laser('right_arm', 4)] }),
    ).toEqual({ 'medium-laser': 2 });
    expect(
      counts(armed, bare, { currentStructurePerLocation: { right_arm: 0 } }),
    ).toEqual({ 'medium-laser': 1 });
  });

  it.each([
    ['targeting-computer', 'ISTargeting Computer'],
    ['clan-targeting-computer', 'CLTargeting Computer (OMNIPOD)'],
    ['clan-light-active-probe', 'CLLightActiveProbe'],
    ['clan-plasma-cannon', 'Plasma Cannon (Clan)'],
    ['inarc', 'ISImprovedNarc'],
  ])('leaves out a destroyed %s its slot calls %s', (id, name) => {
    const unit = { ...base, equipment: [item(id, RIGHT_TORSO, 3)] };
    const shot = (slot: number, slotIndex = slot) => ({
      destroyedComponents: [
        {
          ...laser('RIGHT_TORSO', slot),
          name,
          hits: [
            {
              location: 'right_torso',
              slotIndex,
              componentName: name,
              componentType: 'equipment' as const,
            },
          ] as unknown as IDestroyedComponent['hits'],
        },
      ],
    });
    expect(stored(unit, bare)).toHaveLength(1);
    expect(stored(unit, bare, shot(3))).toEqual([]);
    // A refit since then moved it; only its hits follow.
    expect(stored(unit, bare, shot(0, 3))).toEqual([]);
  });

  it('counts a weapon an older battle named without its place', () => {
    expect(
      counts(armed, bare, { destroyedComponents: [laser('unknown', -1)] }),
    ).toEqual({ 'medium-laser': 2 });
  });

  it('gives them to the next refit of any unit', () => {
    const { toBuy } = refitSupply(
      refitWork({ ...bare, id: 'other' }, armed).parts,
      stored(armed, bare),
    );
    expect(toBuy.map(({ partId }) => partId)).toEqual(['ac-5-ammo']);
  });

  it('gives an actuator only to a unit of its weight', () => {
    const handless: UnitState = {
      ...base,
      armActuators: {
        ...base.armActuators,
        [LEFT_ARM]: { lowerArm: true, hand: false },
      },
    };
    const lots = stored(base, handless);
    expect(lots).toMatchObject([{ partId: 'hand-actuator', unitTonnage: 50 }]);
    const bought = (tonnage: number) =>
      refitSupply(
        refitWork({ ...handless, tonnage }, { ...base, tonnage }).parts,
        lots,
      ).toBuy.length;
    expect(bought(50)).toBe(0);
    expect(bought(55)).toBe(1);
  });

  it('keeps the engine by its rating and the heat sinks out of it', () => {
    const next: UnitState = { ...base, engineType: EngineType.XL_IS };
    expect(names(base, next)).toEqual(['Engine 250 Fusion (50 Tons)']);
    expect(
      names(base, next, {
        destroyedComponents: [
          {
            location: 'center_torso',
            slot: 0,
            name: 'Engine',
            componentType: 'engine',
            destroyedAt: 'm1',
          },
        ],
      }),
    ).toEqual([]);
    const doubled: UnitState = {
      ...base,
      heatSinkType: HeatSinkType.DOUBLE_IS,
    };
    expect(counts(base, doubled)).toEqual({ 'single-heat-sink': 10 });
  });
});
