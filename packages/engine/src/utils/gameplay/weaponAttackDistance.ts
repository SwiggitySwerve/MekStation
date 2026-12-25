import type { IHexCoordinate } from '@/types/gameplay';

import { flightRange } from './aerospace/flightAttack';
import { hexDistance, hexEquals } from './hexMath';
import {
  groundedDropShipFootprint,
  groundedDropShipOccupant,
  type IFootprintUnit,
} from './unitFootprint';

export interface IWeaponRangeEndpoint extends IFootprintUnit {
  readonly position: IHexCoordinate;
}

interface IWeaponAttackGeometry {
  readonly distance: number;
  readonly targetFootprint?: readonly IHexCoordinate[];
}

export const SAME_HEX_ATTACK_DETAILS =
  'Attacker and target occupy the same hex';
const ZERO_RANGE_ATTACK_DETAILS = 'Only infantry weapons shoot at zero range';

export function zeroRangeAttackDetails(
  attacker: IHexCoordinate,
  target: IHexCoordinate,
): string {
  return hexEquals(attacker, target)
    ? SAME_HEX_ATTACK_DETAILS
    : ZERO_RANGE_ATTACK_DETAILS;
}

/**
 * Ground-map weapons measure between the closest occupied hexes. The line
 * chosen for sight and the center used for facing are independent of range.
 * MegaMek 48fcb2f64a1b, Compute.java:2003-2017,2114-2124.
 */
export function weaponAttackGeometry(
  attacker: IWeaponRangeEndpoint,
  target: IWeaponRangeEndpoint,
  targetPosition = target.position,
  attackerPosition = attacker.position,
): IWeaponAttackGeometry {
  // An explicit origin or aim point does not relocate a unit's footprint.
  // This matches occupiedLosEndpoint in the sight calculation.
  const fromShip =
    hexEquals(attackerPosition, attacker.position) &&
    groundedDropShipOccupant(attacker);
  const toShip =
    hexEquals(targetPosition, target.position) &&
    groundedDropShipOccupant(target);
  if (!fromShip && !toShip)
    return {
      distance: flightRange(
        attacker,
        target,
        hexDistance(attackerPosition, targetPosition),
      ),
    };

  const from = fromShip
    ? groundedDropShipFootprint(attackerPosition)
    : [attackerPosition];
  const to = toShip
    ? groundedDropShipFootprint(targetPosition)
    : [targetPosition];
  let distance = Infinity;
  for (const a of from) {
    for (const b of to) distance = Math.min(distance, hexDistance(a, b));
  }
  return {
    distance: flightRange(attacker, target, distance),
    targetFootprint: toShip ? to : undefined,
  };
}

export function weaponAttackDistance(
  attacker: IWeaponRangeEndpoint,
  target: IWeaponRangeEndpoint,
  targetPosition = target.position,
  attackerPosition = attacker.position,
): number {
  return weaponAttackGeometry(
    attacker,
    target,
    targetPosition,
    attackerPosition,
  ).distance;
}
