import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  computeVehicleBVFromState,
  toVehicleBVInput,
  type VehicleBVStateSubset,
} from '../vehicleBVAdapter';

function baseState(
  overrides: Partial<VehicleBVStateSubset> = {},
): VehicleBVStateSubset {
  return {
    motionType: GroundMotionType.TRACKED,
    tonnage: 30,
    cruiseMP: 4,
    armorType: 'standard',
    armorAllocation: {},
    structureType: 'standard',
    turret: null,
    secondaryTurret: null,
    barRating: null,
    equipment: [],
    ...overrides,
  };
}

describe('toVehicleBVInput', () => {
  it('sums direct and one-level nested numeric armor allocation fields', () => {
    const input = toVehicleBVInput(
      baseState({
        armorAllocation: {
          front: 10,
          rear: 3,
          turret: {
            armor: 7,
            ignoredLabel: 'turret',
            ignoredDeepObject: { armor: 20 },
          },
          ignoredNull: null,
          ignoredString: 'armor',
        },
      }),
    );

    expect(input.totalArmorPoints).toBe(20);
  });

  // ISLRT20.java:56,71 and CLLRT20.java:55,69 share the name "LRT 20".
  it.each([
    ['lrt-20-registry', 'LRT 20', 181],
    ['lrt-20-registry', 'lrt-20', 181],
    ['lrtorpedo20', 'LRT 20', 220],
    ['lrtorpedo20', 'lrt-20', 220],
  ])('prices the %s launcher a file calls %s', (resolvedId, sourceId, bv) => {
    const state = baseState({
      motionType: GroundMotionType.SUBMARINE,
      equipment: [
        {
          id: 'mount-0',
          equipmentId: resolvedId,
          name: 'LRT 20',
          location: VehicleLocation.FRONT,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
          sourceIdentity: { sourceId, resolvedId },
        },
      ],
    });
    expect(computeVehicleBVFromState(state).weaponBV).toBe(bv);
  });
});
