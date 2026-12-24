/**
 * Superheavy tanks and large support vehicles have six armor sides: which one
 * faces an attacker, and what each roll does to it (MegaMek 48fcb2f64
 * `SuperHeavyTank.java:133-333`, `LargeSupportTank.java:121-282`).
 */

import type {
  Facing,
  IHexCoordinate,
  VehicleAttackDirection,
  VehicleHitLocation,
  VehicleSixSide,
  VehicleSixSideClass,
} from '@/types/gameplay';

import { SuperHeavyVehicleLocation } from '@/types/construction/UnitLocation';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { facingToAngle, hexAngle, hexEquals } from './hexMath';

/**
 * The six-side hit table a vehicle with this armor uses; undefined for four
 * sides. A support vehicle of this size is a LargeSupportTank, any other a
 * SuperHeavyTank.
 */
export function vehicleSixSideClass(
  armor: Readonly<Record<string, number | undefined>>,
  unitType: string | undefined,
): VehicleSixSideClass | undefined {
  if (armor[SuperHeavyVehicleLocation.FRONT_RIGHT] === undefined)
    return undefined;
  return unitType === UnitType.SUPPORT_VEHICLE ? 'large_support' : 'superheavy';
}

/**
 * The side that faces `from`, as `sideTable` picks it
 * (`SuperHeavyTank.java:274-333`). A line along a hex side goes to the side it
 * would without terrain to tell the two hexes apart.
 */
export function vehicleSixSideFacing(
  target: IHexCoordinate,
  facing: Facing,
  from: IHexCoordinate,
): VehicleSixSide {
  if (hexEquals(target, from)) return 'front';
  const angle = (hexAngle(target, from) - facingToAngle(facing) + 360) % 360;
  if (angle > 30 && angle <= 90) return 'front_right';
  if (angle > 90 && angle < 150) return 'rear_right';
  if (angle >= 150 && angle < 210) return 'rear';
  if (angle >= 210 && angle < 270) return 'rear_left';
  if (angle >= 270 && angle < 330) return 'front_left';
  return 'front';
}

/** What a roll on the six-side table does; `turret` still picks which one. */
export interface IVehicleSixSideHit {
  readonly location: VehicleHitLocation;
  readonly isTAC: boolean;
  readonly motiveModifier?: number;
}

/**
 * What the struck side adds to a motive roll. A superheavy's rear corners add
 * 1 (`SuperHeavyTank.java:157-170`); a large support vehicle's add 2
 * (`Entity.java:13726-13739`).
 */
function motiveSideModifier(
  side: VehicleSixSide | VehicleAttackDirection,
  sixSides: VehicleSixSideClass,
): number {
  if (side === 'front') return 0;
  if (side === 'rear') return 1;
  if (side === 'front_right' || side === 'front_left') return 2;
  if (side === 'rear_right' || side === 'rear_left')
    return sixSides === 'superheavy' ? 1 : 2;
  // A crash lands on 'left' or 'right', which only `Entity` counts.
  return sixSides === 'superheavy' ? 0 : 2;
}

/**
 * The 2d6 table. `side` is one of the six, or the 'left' or 'right' of a crash,
 * which MegaMek's six-side tables read as the front.
 */
export function vehicleSixSideHit(
  roll: number,
  side: VehicleSixSide | VehicleAttackDirection,
  {
    sixSides,
    hasTurret,
  }: {
    readonly sixSides: VehicleSixSideClass;
    readonly hasTurret?: boolean;
  },
): IVehicleSixSideHit {
  const front = side === 'front' || side === 'left' || side === 'right';
  const frontCorner = side === 'front_right' || side === 'front_left';
  const rearCorner = side === 'rear_right' || side === 'rear_left';
  // No hull-down branch: large vehicles may not go hull down
  // (`Tank.java:1888-1910`).
  const struck: VehicleHitLocation =
    side === 'left' || side === 'right' ? 'front' : side;
  const motive = {
    motiveModifier: motiveSideModifier(side, sixSides),
  };
  const at = (location: VehicleHitLocation, isTAC = false) => ({
    location,
    isTAC,
  });
  switch (roll) {
    case 2:
      return at(struck, true);
    case 3: {
      const moved = frontCorner
        ? 'front'
        : side === 'rear'
          ? 'rear_left'
          : front
            ? 'front_right'
            : struck;
      return { ...at(moved), ...motive };
    }
    case 4:
    case 9:
      return { ...at(struck), ...motive };
    case 5:
      return frontCorner || rearCorner
        ? at(struck)
        : { ...at(struck), ...motive };
    case 8:
      return at(struck, frontCorner || rearCorner);
    case 10:
    case 11:
      return at(hasTurret ? 'turret' : struck);
    case 12:
      return at(hasTurret ? 'turret' : struck, true);
    default:
      return at(struck);
  }
}
