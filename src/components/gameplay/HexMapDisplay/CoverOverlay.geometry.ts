/**
 * Where a cover mark goes on a raised tile: inside the part of the face the
 * viewer can see. Neighbouring marks never share a line, and none crosses a
 * step onto another tile.
 * @spec docs/features/playing-a-battle.md
 */
import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ITabletopProjection } from './tabletopProjection';

import { rotateMapPoint, TABLETOP_DEPTH } from './projection';
import { formatSvgCoordinate } from './renderHelpers';

/** Clear of the tile joint and of the rim around an occupied tile. */
const INSET = 6;
/** Beside a cliff each edge keeps this length, so the shape stays readable. */
const MIN_EDGE = HEX_SIZE * 0.35;
const ROOT3 = Math.sqrt(3);
const MIN_REACH = (MIN_EDGE * ROOT3) / 2;

/** The full outline, or its three viewer-facing edges for partial cover. */
export function tabletopCoverPath(
  hex: IHexCoordinate,
  projection: ITabletopProjection,
  partial: boolean,
): string {
  const { rotationStep, center, contains, lift } = projection;
  const neighbours = hexNeighbors(hex);
  // Edges run clockwise from the lower right. A raised neighbour across one
  // of the first three slides up the screen and hides a strip of this face.
  const reach = (edge: number, share: number): number => {
    const other = neighbours[(edge + 8 - rotationStep) % 6];
    const rise = contains(other) ? Math.max(0, lift(other) - lift(hex)) : 0;
    return HEX_HEIGHT / 2 - INSET - (rise / TABLETOP_DEPTH) * share;
  };
  const back = HEX_HEIGHT / 2 - INSET;
  const front = reach(1, 1);
  const right = Math.min(reach(0, 0.5), back + front - MIN_REACH);
  const left = Math.min(reach(2, 0.5), back + front - MIN_REACH);
  const edges = [
    right,
    Math.min(front, right + left - MIN_REACH),
    left,
    back,
    back,
    back,
  ];
  const { x, y } = center(hex);
  const corners = Array.from({ length: partial ? 4 : 6 }, (_, i) => {
    const before = edges[(i + 5) % 6];
    const after = edges[i];
    const corner = rotateMapPoint(
      { x: (before + after) / ROOT3, y: after - before },
      i - rotationStep,
    );
    return `${formatSvgCoordinate(x + corner.x)},${formatSvgCoordinate(y + corner.y)}`;
  });
  return `M${corners.join('L')}${partial ? '' : 'Z'}`;
}
