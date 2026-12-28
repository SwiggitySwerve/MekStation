import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

/** A hex grid of the given radius with the listed elevation/terrain edits. */
export function makeGrid(
  radius: number,
  edits: ReadonlyArray<{
    readonly coord: IHexCoordinate;
    readonly elevation?: number;
    readonly terrain?: string;
  }> = [],
): IHexGrid {
  const base = createHexGrid({ radius });
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    base.hexes.set(key, {
      ...base.hexes.get(key)!,
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
    });
  }
  return base;
}
