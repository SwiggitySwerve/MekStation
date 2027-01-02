/**
 * Outline only edges between the requested cells and the other cells on
 * the same board. The shared edge is lifted from the included tile.
 */
import type { IHexCoordinate } from '@/types/gameplay';

import { coordToKey, hexEquals, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ITabletopOverlayProjection } from '../HexMapDisplay/Overlays.tabletopAnchor';

import { overlayGroundPoint } from '../HexMapDisplay/Overlays.tabletopAnchor';
import { sharedSide } from '../turnSequence/movementBandMarks';

const MIDDLE = { x: 0, y: 0 };

export function areaBoundary(
  included: readonly IHexCoordinate[],
  outside: ReadonlySet<string>,
  projection: ITabletopOverlayProjection | null,
): string {
  const edges: string[] = [];
  for (const hex of included) {
    for (const neighbor of hexNeighbors(hex)) {
      if (!outside.has(coordToKey(neighbor))) continue;
      const [a, b] = sharedSide(hex, neighbor, MIDDLE, 0.97).map((point) =>
        overlayGroundPoint(projection, hex, point),
      );
      edges.push(
        `M${a.x.toFixed(2)} ${a.y.toFixed(2)}L${b.x.toFixed(2)} ${b.y.toFixed(2)}`,
      );
    }
  }
  return edges.join('');
}

/** `hexEquals` for overlay props that may hold no hex. */
export function coordsEqual(
  left: IHexCoordinate | null | undefined,
  right: IHexCoordinate | null | undefined,
): boolean {
  if (!left || !right) return left === right;
  return hexEquals(left, right);
}
