/**
 * Whether a unit is in or under the water of its hex: the one owner of the
 * question (MegaMek 48fcb2f64 Entity.java:17342-17348, Mek.java:2422-2427,
 * TWGameManager.java:8864-8912).
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { depthUnderSurface } from './movement/fallDrop';
import { unitSightLevel } from './movement/stacking';

/**
 * How deep the unit stands below the surface. 0 on land, on ice or a bridge
 * over water, for what floats, hovers or flies, and without a board.
 */
export function unitWaterDepth(
  grid: IHexGrid | undefined,
  unit: IUnitGameState | undefined,
  position: IHexCoordinate | undefined = unit?.position,
): number {
  if (!grid || !unit || !position) return 0;
  const depth = depthUnderSurface(grid, position);
  if (depth <= 0) return 0;
  const sight = unitSightLevel(unit);
  return sight && sight.heldLevel === undefined ? depth : 0;
}

/** Whether its top is below the surface too. */
export function isUnitUnderWater(
  grid: IHexGrid,
  unit: IUnitGameState,
  position?: IHexCoordinate,
): boolean {
  const depth = unitWaterDepth(grid, unit, position);
  return depth > 0 && depth > (unitSightLevel(unit)?.height ?? 0);
}
