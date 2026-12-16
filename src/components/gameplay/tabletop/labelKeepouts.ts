/**
 * Compact movement cost chips near labelled units, as screen keep-out rects
 * for the tag layout. Only cells within two rings of a labelled unit are read,
 * never the whole board, and the geometry comes from the chip's one owner
 * (`compactMovementChip`), so the layout keeps names off exactly what the
 * cells draw.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { IHexCoordinate, IMovementRangeHex } from '@/types/gameplay';

import {
  compactMovementChip,
  type IChipView,
} from '@/components/gameplay/HexMapDisplay/HexCell.compactMovementChip';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';

import type { ILabelPoint, ILabelRect } from './labelLayout';

/** Rings around each labelled unit whose cost chips a plate can reach. */
export const LABEL_KEEPOUT_RINGS = 2;

/** Per-cell movement source: the projection frame entry the cell draws. */
export interface ILabelMovementSource {
  readonly movement?: IMovementRangeHex;
}

export function movementChipKeepouts(
  centres: readonly IHexCoordinate[],
  lookup: ReadonlyMap<string, ILabelMovementSource>,
  screen: (hex: IHexCoordinate) => ILabelPoint,
  scale: number,
  view?: IChipView,
): ILabelRect[] {
  if (lookup.size === 0 || !(scale > 0)) return [];
  const seen = new Set<string>();
  const rects: ILabelRect[] = [];
  for (const centre of centres) {
    for (const hex of hexesInRange(centre, LABEL_KEEPOUT_RINGS)) {
      const key = coordToKey(hex);
      if (seen.has(key)) continue;
      seen.add(key);
      const movement = lookup.get(key)?.movement;
      // The reach badge draws only for reachable cells.
      if (!movement?.reachable) continue;
      // Chip rect is in upright world units around the lifted centre.
      const { rect } = compactMovementChip(movement, 0, 0, view);
      const at = screen(hex);
      rects.push({
        x: (at.x + rect.x) * scale,
        y: (at.y + rect.y) * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      });
    }
  }
  return rects;
}
