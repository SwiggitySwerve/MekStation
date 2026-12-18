import type {
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
  MovementType,
} from '@/types/gameplay';

import { getOccupant } from '../hexGrid';
import { coordToKey, hexEquals } from '../hexMath';

type Mode = MovementType | MovementTravelMode;

/** A turn in place does not create a new arrival. An explicit loop does.
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
export function leavesMovementOrigin(
  from: IHexCoordinate,
  to: IHexCoordinate,
  path?: readonly IHexCoordinate[],
): boolean {
  return (
    !hexEquals(from, to) ||
    (path?.some((hex) => !hexEquals(from, hex)) ?? false)
  );
}

/**
 * Live grids distinguish a legal stop, transit and leaving the original
 * position. Legacy grids have only an occupant id, with no side or height.
 * MegaMek 48fcb2f64, MoveStep.java:901-916,1314-1329,4105-4149.
 */
export function canEndMovementAt(
  grid: IHexGrid,
  cell: IHexCoordinate,
  mode: Mode,
  unitId?: string,
): boolean {
  const live = grid.movementOccupancy;
  if (!live) {
    const id = getOccupant(grid, cell);
    return id === null || id === unitId;
  }
  if (unitId !== undefined && unitId !== live.unitId) return false;
  const decision = live.byHex.get(coordToKey(cell));
  return (
    !decision || (mode === 'jump' ? decision.canEndJump : decision.canEndGround)
  );
}

export function canPassMovementHex(
  grid: IHexGrid,
  cell: IHexCoordinate,
  mode: Mode,
): boolean {
  const live = grid.movementOccupancy;
  if (!live) return getOccupant(grid, cell) === null;
  return (
    mode === 'jump' || (live.byHex.get(coordToKey(cell))?.canPassGround ?? true)
  );
}

export function canLeaveMovementHex(
  grid: IHexGrid,
  cell: IHexCoordinate,
  mode: Mode,
  unitId?: string,
): boolean {
  const live = grid.movementOccupancy;
  if (!live)
    return unitId === undefined || canEndMovementAt(grid, cell, mode, unitId);
  if (unitId !== undefined && unitId !== live.unitId) return false;
  if (mode === 'jump') return true;
  // A new waypoint leg is still part of the same move. Only its actual
  // starting hex has the exception for leaving a hex with an enemy.
  if (!hexEquals(live.origin, cell))
    return canPassMovementHex(grid, cell, mode);
  return live.byHex.get(coordToKey(cell))?.canLeaveStart ?? true;
}
