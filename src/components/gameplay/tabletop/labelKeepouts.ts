/**
 * Compact movement cost chips near labelled units, as screen keep-out rects
 * for the tag layout. Ordinary tags use two nearby rings. A focused name
 * may move farther out, so it needs every reachable destination. The
 * geometry comes from the chip's one owner
 * (`compactMovementChip`), so the layout keeps names off exactly what the
 * cells draw.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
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

function* nearbyCells(
  centres: readonly IHexCoordinate[],
  lookup: ReadonlyMap<string, ILabelMovementSource>,
): Iterable<ILabelMovementSource> {
  const seen = new Set<string>();
  for (const centre of centres) {
    for (const hex of hexesInRange(centre, LABEL_KEEPOUT_RINGS)) {
      const key = coordToKey(hex);
      if (seen.has(key)) continue;
      seen.add(key);
      const cell = lookup.get(key);
      if (cell) yield cell;
    }
  }
}

export function movementChipKeepouts(
  centres: readonly IHexCoordinate[],
  lookup: ReadonlyMap<string, ILabelMovementSource>,
  screen: (hex: IHexCoordinate) => ILabelPoint,
  scale: number,
  view?: IChipView & { readonly protectTaps?: boolean },
): ILabelRect[] {
  if (lookup.size === 0 || !(scale > 0)) return [];
  if (!centres.length) return [];
  const rects: ILabelRect[] = [];
  const cells = view?.protectTaps
    ? lookup.values()
    : nearbyCells(centres, lookup);
  for (const { movement } of cells) {
    // The reach badge draws only for reachable cells.
    if (!movement?.reachable) continue;
    // Chip rect is in upright world units around the lifted centre.
    // A hex too small on screen for a readable chip draws none.
    const chip = compactMovementChip(movement, 0, 0, { ...view, scale });
    if (!chip) continue;
    const { rect } = chip;
    const at = screen(movement.hex);
    rects.push({
      x: (at.x + rect.x) * scale,
      y: (at.y + rect.y) * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    });
    // The cost may sit at the back edge of a tile behind a miniature.
    // Reserve the central part of its actual tap area independently.
    if (view?.protectTaps) {
      const radius = Math.min(10, (rect.width * scale) / 2);
      rects.push({
        x: at.x * scale - radius,
        y: at.y * scale - radius,
        width: 2 * radius,
        height: 2 * radius,
      });
    }
  }
  return rects;
}
