/** Tables and armor layout the combat and support vehicle handlers share. */

import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/** BLK motion type names both families accept. */
export const COMBAT_MOTION_TYPES: Record<string, GroundMotionType> = {
  tracked: GroundMotionType.TRACKED,
  wheeled: GroundMotionType.WHEELED,
  hover: GroundMotionType.HOVER,
  vtol: GroundMotionType.VTOL,
  naval: GroundMotionType.NAVAL,
  hydrofoil: GroundMotionType.HYDROFOIL,
  submarine: GroundMotionType.SUBMARINE,
  wige: GroundMotionType.WIGE,
  glider: GroundMotionType.WIGE, // EntityMovementMode.parseFromString alias
  rail: GroundMotionType.RAIL,
  maglev: GroundMotionType.MAGLEV,
};

/** BLK equipment block names both families place. */
export const COMBAT_VEHICLE_LOCATIONS: Record<
  string,
  VehicleLocation | SuperHeavyVehicleLocation
> = {
  front: VehicleLocation.FRONT,
  'front right': SuperHeavyVehicleLocation.FRONT_RIGHT,
  'front left': SuperHeavyVehicleLocation.FRONT_LEFT,
  'rear right': SuperHeavyVehicleLocation.REAR_RIGHT,
  'rear left': SuperHeavyVehicleLocation.REAR_LEFT,
  left: VehicleLocation.LEFT,
  'left side': VehicleLocation.LEFT,
  right: VehicleLocation.RIGHT,
  'right side': VehicleLocation.RIGHT,
  rear: VehicleLocation.REAR,
  turret: VehicleLocation.TURRET,
  'turret 2': VehicleLocation.TURRET_2,
  body: VehicleLocation.BODY,
};

/**
 * A chassis armor layout over fresh zeroes for the standard locations; extra
 * locations in the layout are kept.
 */
export function overStandardVehicleArmor(
  layoutArmor: Readonly<Record<string, number>>,
): Record<string, number> {
  const result: Record<string, number> = {
    [VehicleLocation.FRONT]: 0,
    [VehicleLocation.LEFT]: 0,
    [VehicleLocation.RIGHT]: 0,
    [VehicleLocation.REAR]: 0,
    [VehicleLocation.TURRET]: 0,
    [VehicleLocation.TURRET_2]: 0,
    [VehicleLocation.BODY]: 0,
  };

  return Object.assign(result, layoutArmor);
}
