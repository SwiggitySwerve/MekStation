/** How deep a unit is in the water of its hex: the one owner of the question. */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';

import { waterDepthAtPosition } from './waterDepth';

/** Levels of water around the unit; 0 without a board. */
export function unitWaterDepth(
  grid: IHexGrid | undefined,
  unit: IUnitGameState | undefined,
): number {
  return grid && unit ? waterDepthAtPosition(grid, unit.position) : 0;
}
