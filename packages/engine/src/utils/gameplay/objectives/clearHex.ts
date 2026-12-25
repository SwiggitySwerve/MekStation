import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { coordToKey, hexDistance } from '../hexMath';

/** The clear hex nearest a spot, or the nearest hex of a board without one. */
export function clearHexNearest(
  grid: IHexGrid,
  spot: IHexCoordinate,
  taken: ReadonlySet<string>,
): IHexCoordinate | undefined {
  const free = Array.from(grid.hexes.values()).filter(
    ({ coord }) => !taken.has(coordToKey(coord)),
  );
  const clear = free.filter(({ terrain }) => !terrain || terrain === 'clear');
  return (clear.length > 0 ? clear : free)
    .map(({ coord }) => ({ coord, away: hexDistance(coord, spot) }))
    .sort(
      (a, b) =>
        a.away - b.away || a.coord.r - b.coord.r || a.coord.q - b.coord.q,
    )[0]?.coord;
}
