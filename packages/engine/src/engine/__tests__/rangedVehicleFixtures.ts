import type { IWeapon } from '@/simulation/ai/types';

import {
  VehicleLocation,
  type VTOLLocation,
} from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { getVehicleWeaponArcs } from '@/utils/gameplay/vehicleFiringArc';

import { makeMediumLaser } from './attackSessionFixtures';

export function chinVehicleInit(motionType: GroundMotionType) {
  const base = SAMPLE_VEHICLE_INIT;
  return {
    motionType,
    turretType: TurretType.CHIN,
    originalCruiseMP: motionType === GroundMotionType.VTOL ? 6 : 4,
    altitude: 0,
    armor: { ...base.armor, [VehicleLocation.TURRET]: 10 },
    structure: { ...base.structure, [VehicleLocation.TURRET]: 5 },
  };
}

export function makeVehicleLaser(
  id: string,
  mountLocation: VehicleLocation | VTOLLocation,
  isTurretMounted: boolean,
  turretType?: TurretType,
): IWeapon {
  // Identical Short-range (3/6/9), minRange 0, Energy stats control for all
  // branch-specific range, minimum-range, ammo, and category differences.
  return makeMediumLaser(id, {
    location: mountLocation,
    vehicleMountLocation: mountLocation,
    vehicleIsTurretMounted: isTurretMounted,
    mountingArcs: getVehicleWeaponArcs({
      mountLocation,
      isTurretMounted,
      isSponsonMounted: false,
      turretType,
      turretLocked: false,
    }),
  });
}
