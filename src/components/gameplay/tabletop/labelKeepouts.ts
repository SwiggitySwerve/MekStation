/**
 * Compact movement cost chips near labelled units, as screen keep-out rects
 * for the tag layout. Ordinary tags use two nearby rings. A focused name
 * may move farther out, so it needs every reachable destination. The
 * geometry comes from the chip's one owner
 * (`compactMovementChip`), so the layout keeps names off exactly what the
 * cells draw.
 */
import type { IHexCoordinate, IMovementRangeHex } from '@/types/gameplay';

import {
  compactMovementChip,
  type IChipView,
} from '@/components/gameplay/HexMapDisplay/HexCell.compactMovementChip';
import {
  projectionBadgeLayout,
  type ProjectionBadgeFacts,
} from '@/components/gameplay/HexMapDisplay/HexCell.projectionBadges';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
} from '@/utils/gameplay/hexMath';

import type { ILabelPoint, ILabelRect } from './labelLayout';
import type { INearbyPrice } from './labelTypes';

import { NEIGHBOUR_SPACING } from './labelMetrics';

/** Rings around each labelled unit whose cost chips a plate can reach. */
export const LABEL_KEEPOUT_RINGS = 2;

/** Per-cell movement source: the projection frame entry the cell draws. */
export interface ILabelMovementSource extends ProjectionBadgeFacts {
  readonly hex?: IHexCoordinate;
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

/** In shooting, the map also paints BLK and MIX on nearby hexes. */
export function projectionBadgeKeepouts(
  centres: readonly IHexCoordinate[],
  lookup: ReadonlyMap<string, ILabelMovementSource>,
  screen: (hex: IHexCoordinate) => ILabelPoint,
  scale: number,
): ILabelRect[] {
  const rects: ILabelRect[] = [];
  for (const cell of nearbyCells(centres, lookup)) {
    if (!cell.hex || !cell.status) continue;
    const at = screen(cell.hex);
    const badge = projectionBadgeLayout(cell, at.x, at.y, true);
    if (!badge) continue;
    const { x, y, width, height } = badge.rect;
    rects.push({
      x: x * scale,
      y: y * scale,
      width: width * scale,
      height: height * scale,
    });
  }
  return rects;
}

export function movementChipKeepouts(
  ...args: Parameters<typeof movementReservations>
): ILabelRect[] {
  return movementReservations(...args).chips;
}

export function movementReservations(
  centres: readonly IHexCoordinate[],
  lookup: ReadonlyMap<string, ILabelMovementSource>,
  screen: (hex: IHexCoordinate) => ILabelPoint,
  scale: number,
  view?: IChipView & { readonly protectTaps?: boolean },
  mover?: IHexCoordinate,
): { chips: ILabelRect[]; nearbyPrices: INearbyPrice[] } {
  const chips: ILabelRect[] = [];
  const nearbyPrices: INearbyPrice[] = [];
  if (!lookup.size || !(scale > 0) || !centres.length)
    return { chips, nearbyPrices };
  const cells = view?.protectTaps
    ? lookup.values()
    : nearbyCells(centres, lookup);
  for (const { movement } of cells) {
    // The reach badge draws only for reachable cells.
    if (!movement?.reachable) continue;
    // Chip rect is in upright world units around the lifted centre.
    // A hex too small on screen for a readable chip draws none.
    const chip = compactMovementChip(movement, 0, 0, { ...view, scale });
    if (!chip && !view?.protectTaps) continue;
    const at = screen(movement.hex);
    let price: ILabelRect | undefined;
    if (chip) {
      const { rect } = chip;
      price = {
        x: (at.x + rect.x) * scale,
        y: (at.y + rect.y) * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      };
      chips.push(price);
    }
    // The cost may sit at the back edge of a tile behind a miniature.
    // Reserve the central part of its actual tap area independently.
    if (view?.protectTaps) {
      // At a distant zoom reserve the central half of the projected tile.
      // Using its full width blocks even the gaps between adjacent rows.
      const width = chip?.rect.width ?? NEIGHBOUR_SPACING / 2;
      const radius = Math.min(10, (width * scale) / 2);
      const tap = {
        x: at.x * scale - radius,
        y: at.y * scale - radius,
        width: 2 * radius,
        height: 2 * radius,
      };
      chips.push(tap);
      if (price && mover) {
        const ring = hexDistance(mover, movement.hex);
        if (ring > 0 && ring <= LABEL_KEEPOUT_RINGS)
          nearbyPrices.push({
            key: coordToKey(movement.hex),
            price,
            tap,
            ring,
          });
      }
    }
  }
  return { chips, nearbyPrices };
}
