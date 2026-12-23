import type { IHex, IHexCoordinate, IHexGrid } from '@/types/gameplay';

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
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key)!;
    hexes.set(key, {
      ...existing,
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
    });
  }
  return { config: base.config, hexes };
}
