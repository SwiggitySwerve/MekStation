/** What a refit takes off, where it goes, and which later refit can use it. */
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { UnitState } from '@/unit-editor/unitState';

import { PartQuality } from '@/types/campaign/quality/PartQuality';
import { CockpitType } from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultUnitState } from '@/unit-editor/unitState';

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
