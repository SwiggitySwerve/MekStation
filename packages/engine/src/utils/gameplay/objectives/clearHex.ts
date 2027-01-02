import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { coordToKey, hexDistance } from '../hexMath';

/** A rampart is clear ground with a name. */
const CLEAR: ReadonlySet<string> = new Set([
  '',
  TerrainType.Clear,
  TerrainType.Rampart,
]);

/** The clear hex nearest a spot, or the nearest hex of a board without one. */
export function clearHexNearest(
  grid: IHexGrid,
  spot: IHexCoordinate,
  taken: ReadonlySet<string>,
): IHexCoordinate | undefined {
  const free = Array.from(grid.hexes.values()).filter(
    ({ coord }) => !taken.has(coordToKey(coord)),
  );
  const clear = free.filter(({ terrain }) => CLEAR.has(terrain ?? ''));
  return (clear.length > 0 ? clear : free)
    .map(({ coord }) => ({ coord, away: hexDistance(coord, spot) }))
    .sort(
      (a, b) =>
        a.away - b.away || a.coord.r - b.coord.r || a.coord.q - b.coord.q,
    )[0]?.coord;
}
