/**
 * Outline only edges between the requested cells and the other cells on
 * the same board. The shared edge is lifted from the included tile.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import type { IHexCoordinate } from '@/types/gameplay';

import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ITabletopOverlayProjection } from '../HexMapDisplay/Overlays.tabletopAnchor';

import { overlayHexCenter } from '../HexMapDisplay/Overlays.tabletopAnchor';
import { sharedSide } from '../turnSequence/movementBandMarks';

export function areaBoundary(
  included: readonly IHexCoordinate[],
  outside: ReadonlySet<string>,
  projection: ITabletopOverlayProjection | null,
): string {
  const edges: string[] = [];
  for (const hex of included) {
    const center = overlayHexCenter(projection, hex);
    for (const neighbor of hexNeighbors(hex)) {
      if (!outside.has(coordToKey(neighbor))) continue;
      const [a, b] = sharedSide(hex, neighbor, center, 0.97);
      edges.push(
        `M${a.x.toFixed(2)} ${a.y.toFixed(2)}L${b.x.toFixed(2)} ${b.y.toFixed(2)}`,
      );
    }
  }
  return edges.join('');
}
