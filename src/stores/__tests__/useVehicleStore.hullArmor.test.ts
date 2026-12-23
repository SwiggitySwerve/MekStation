import { createDefaultVehicleState, VehicleState } from '@/stores/vehicleState';
/** @spec openspec/specs/vehicle-unit-system/spec.md */
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getTotalVehicleArmor } from '@/utils/construction/vehicle/armor';
import {
  getVehicleArmoredLocations,
  getVehicleArmorProfile,
} from '@/utils/construction/vehicle/armorLimits';

import { createVehicleStore } from '../useVehicleStore';
import { clearAllVehicleStores } from '../vehicleStoreRegistry';

const FOUR_SIDE = {
  [VehicleLocation.FRONT]: 12,
  [VehicleLocation.LEFT]: 11,
  [VehicleLocation.RIGHT]: 8,
  [VehicleLocation.REAR]: 5,
};
const SOURCE_LOCATIONS = [
  VehicleLocation.FRONT,
  VehicleLocation.LEFT,
  VehicleLocation.RIGHT,
  VehicleLocation.REAR,
];
const MOUNT = {
  id: 'mount-left',
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
  location: VehicleLocation.LEFT,
  isRearMounted: false,
  isTurretMounted: false,
  isSponsonMounted: false,
};

function makeStore(
  tonnage: number,
  overrides: Partial<VehicleState> = {},
  unitType: UnitType.VEHICLE | UnitType.SUPPORT_VEHICLE = UnitType.VEHICLE,
) {
  const initial = createDefaultVehicleState({
    id: '44444444-4444-4444-8444-444444444444',
    name: 'Hull armor',
    tonnage,
    techBase: TechBase.INNER_SPHERE,
    unitType,
    motionType: overrides.motionType,
  });
  return createVehicleStore({
    ...initial,
    armorAllocation: { ...initial.armorAllocation, ...FOUR_SIDE },
    sourceArmorLocations: SOURCE_LOCATIONS,
    equipment: [MOUNT] as unknown as VehicleState['equipment'],
    armorTonnage: 2,
    ...overrides,
  });
}

/** Points the editor cannot show: allocated to a location the hull lacks. */
function hiddenPoints(state: VehicleState): number {
  const installed = new Set<string>(
    getVehicleArmoredLocations(getVehicleArmorProfile(state)),
  );
  return Object.entries(state.armorAllocation)
    .filter(([location]) => !installed.has(location))
    .reduce((sum, [, points]) => sum + points, 0);
}

const SIX_SIDE = {
  [SuperHeavyVehicleLocation.FRONT_LEFT]: 6,
  [SuperHeavyVehicleLocation.REAR_LEFT]: 5,
  [SuperHeavyVehicleLocation.FRONT_RIGHT]: 4,
  [SuperHeavyVehicleLocation.REAR_RIGHT]: 4,
};

beforeEach(() => {
  clearAllVehicleStores();
  localStorage.clear();
});
afterEach(() => clearAllVehicleStores());

describe('vehicle hull change keeps side armor on editable locations', () => {
  it('moves each side to its front and rear sides when 100 t becomes 101 t', () => {
    const store = makeStore(100);
    const before = store.getState();
    store.getState().setTonnage(101);
    const after = store.getState();

    expect(after.isSuperheavy).toBe(true);
    expect(after.armorAllocation).toMatchObject({
      [VehicleLocation.FRONT]: 12,
      [VehicleLocation.REAR]: 5,
      [VehicleLocation.LEFT]: 0,
      [VehicleLocation.RIGHT]: 0,
      ...SIX_SIDE,
    });
    expect(hiddenPoints(after)).toBe(0);
    expect(getTotalVehicleArmor(after.armorAllocation)).toBe(
      getTotalVehicleArmor(before.armorAllocation),
    );
    expect(after.sourceArmorLocations).toEqual([
      VehicleLocation.FRONT,
      VehicleLocation.REAR,
      SuperHeavyVehicleLocation.FRONT_LEFT,
      SuperHeavyVehicleLocation.REAR_LEFT,
      SuperHeavyVehicleLocation.FRONT_RIGHT,
      SuperHeavyVehicleLocation.REAR_RIGHT,
    ]);
    expect(after.equipment).toBe(before.equipment);
    expect(after.armorTonnage).toBe(2);
    expect(before.armorAllocation[VehicleLocation.LEFT]).toBe(11);
  });

  it('restores the original four-side allocation when 101 t returns to 100 t', () => {
    const store = makeStore(100);
    const original = store.getState().armorAllocation;
    store.getState().setTonnage(101);
    store.getState().setTonnage(100);
    const after = store.getState();

    expect(after.isSuperheavy).toBe(false);
    expect(after.armorAllocation).toEqual(original);
    expect(after.sourceArmorLocations).toEqual(SOURCE_LOCATIONS);
    expect(hiddenPoints(after)).toBe(0);
  });

  it('merges six sides into left and right when a superheavy becomes a tank', () => {
    const initial = createDefaultVehicleState({
      id: '55555555-5555-4555-8555-555555555555',
      name: 'Superheavy',
      tonnage: 150,
      techBase: TechBase.INNER_SPHERE,
    });
    const store = createVehicleStore({
      ...initial,
      armorAllocation: {
        ...initial.armorAllocation,
        [VehicleLocation.FRONT]: 12,
        [VehicleLocation.REAR]: 5,
        ...SIX_SIDE,
      },
    });
    store.getState().setTonnage(90);
    const after = store.getState();

    expect(after.armorAllocation).toEqual({
      ...initial.armorAllocation,
      ...FOUR_SIDE,
    });
    expect(after.sourceArmorLocations).toBeUndefined();
    expect(hiddenPoints(after)).toBe(0);
  });

  it('converts when a motion change crosses the hull threshold, and back', () => {
    const store = makeStore(60);
    const original = store.getState().armorAllocation;
    store.getState().setMotionType(GroundMotionType.HOVER);
    expect(store.getState().isSuperheavy).toBe(true);
    expect(store.getState().armorAllocation).toMatchObject(SIX_SIDE);
    expect(hiddenPoints(store.getState())).toBe(0);
    store.getState().setMotionType(GroundMotionType.TRACKED);
    expect(store.getState().armorAllocation).toEqual(original);
    expect(store.getState().sourceArmorLocations).toEqual(SOURCE_LOCATIONS);
  });

  it('uses the support hull for support vehicles', () => {
    const store = makeStore(
      300,
      { motionType: GroundMotionType.RAIL },
      UnitType.SUPPORT_VEHICLE,
    );
    store.getState().setTonnage(301);
    expect(store.getState().armorAllocation).toMatchObject(SIX_SIDE);
    expect(hiddenPoints(store.getState())).toBe(0);
  });

  it('leaves allocation and source locations untouched when the hull is unchanged', () => {
    const store = makeStore(50);
    const before = store.getState();
    store.getState().setTonnage(60);
    store.getState().setMotionType(GroundMotionType.WHEELED);
    const after = store.getState();
    expect(after.armorAllocation).toBe(before.armorAllocation);
    expect(after.sourceArmorLocations).toBe(before.sourceArmorLocations);
    expect(after.armorTonnage).toBe(2);
  });
});
