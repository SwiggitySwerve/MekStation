import { useMemo, useRef } from 'react';

import type { IGameState, IHexGrid, IHexTerrain } from '@/types/gameplay';

import { hexTerrainFromGrid } from '@/engine/GameEngine.helpers';
import { copySessionGrid } from '@/utils/gameplay/sessionTerrain';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

const NO_TERRAIN: readonly IHexTerrain[] = [];

/** Whether both boards have the same hexes with the same ground and height. */
function sameGround(a: IHexGrid, b: IHexGrid): boolean {
  if (a.hexes.size !== b.hexes.size) return false;
  for (const [key, hex] of a.hexes) {
    const other = b.hexes.get(key);
    if (
      !other ||
      other.terrain !== hex.terrain ||
      other.elevation !== hex.elevation
    )
      return false;
  }
  return true;
}

/**
 * The terrain the map draws. A new list draws every hex again, and a server
 * battle has a new grid after every event, so the list stays the same one
 * until the ground or height of a hex changes.
 *
 * A local battle changes its grid in place, so its changed hexes (fires,
 * wrecks, fallen walls) are read from the battle's state.
 */
export function useBoardTerrain(
  grid: IHexGrid | null,
  overrides: IGameState['terrainOverrides'],
): readonly IHexTerrain[] {
  const drawn = useRef<{
    readonly board: IHexGrid;
    readonly terrain: readonly IHexTerrain[];
  } | null>(null);
  return useMemo(() => {
    if (!grid) return NO_TERRAIN;
    const board = applyTerrainOverridesToGrid(copySessionGrid(grid), overrides);
    if (!drawn.current || !sameGround(drawn.current.board, board))
      drawn.current = { board, terrain: hexTerrainFromGrid(board) };
    return drawn.current.terrain;
  }, [grid, overrides]);
}
