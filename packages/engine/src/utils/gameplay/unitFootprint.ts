import type { Facing, IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import type { ILOSUnitOccupantState } from './lineOfSight.types';

import { isRepresentedAerospaceAirborne } from './combatAirborne';
import { hexNeighbors } from './hexMath';

/** A projected unit may have flight status without its private combat state. */
export interface IFootprintUnit extends Pick<
  IUnitGameState,
  'combatState' | 'isAirborne' | 'hasRetreated'
> {
  readonly id?: string;
  readonly unitType?: string;
  readonly destroyed?: boolean;
}

/**
 * Hexes a grounded DropShip occupies: its position first, then the six
 * adjacent hexes. Pinned MegaMek 48fcb2f64,
 * `megamek/src/megamek/common/units/Dropship.java:567-607`
 * (`secondaryPositions` 0..6 at altitude 0) and `Entity.java:2753-2755`
 * (`getOccupiedCoords`).
 */
export function groundedDropShipFootprint(
  center: IHexCoordinate,
  facing: Facing = 0,
): readonly IHexCoordinate[] {
  const neighbors = hexNeighbors(center);
  // Secondary position 1 is the nose. LOS keeps the first equal clear line.
  return [center, ...neighbors.slice(facing), ...neighbors.slice(0, facing)];
}

export function isDropShipUnit(
  unit: Pick<ILOSUnitOccupantState, 'unitType'>,
): boolean {
  return unit.unitType?.toLowerCase().replace(/[^a-z0-9]/g, '') === 'dropship';
}

export function isGroundedUnit(unit: ILOSUnitOccupantState): boolean {
  if (unit.destroyed) return false;
  if (unit.grounded !== undefined) return unit.grounded;
  if (unit.airborne !== undefined) return !unit.airborne;
  if (unit.altitude !== undefined) return unit.altitude <= 0;
  return true;
}

export function isUnitActiveOnMap(unit: IFootprintUnit): boolean {
  if (unit.destroyed || unit.hasRetreated === true) {
    return false;
  }
  if (
    unit.combatState?.kind === 'aero' &&
    (unit.combatState.state.destroyed === true ||
      unit.combatState.state.offMap === true)
  ) {
    return false;
  }
  return true;
}

export function unitToLosOccupantState(
  unit: IFootprintUnit,
  rosterUnitType?: string,
): ILOSUnitOccupantState {
  const aeroState =
    unit.combatState?.kind === 'aero' ? unit.combatState.state : undefined;
  const altitude = aeroState?.altitude;
  const airborne = isRepresentedAerospaceAirborne(unit) ?? unit.isAirborne;

  return {
    id: unit.id,
    unitType: unit.unitType ?? rosterUnitType,
    destroyed: unit.destroyed || aeroState?.destroyed === true,
    ...(airborne !== undefined ? { airborne } : {}),
    ...(altitude !== undefined ? { altitude } : {}),
  };
}

export function groundedDropShipOccupant(
  unit: IFootprintUnit,
  rosterUnitType?: string,
): ILOSUnitOccupantState | undefined {
  if (!isUnitActiveOnMap(unit)) return undefined;
  const occupant = unitToLosOccupantState(unit, rosterUnitType);
  return isDropShipUnit(occupant) && isGroundedUnit(occupant)
    ? occupant
    : undefined;
}
