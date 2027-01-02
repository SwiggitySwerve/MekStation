/**
 * Where a cover mark goes: inside its own tile, so neighbouring marks never
 * share a line. On a raised tile it keeps to the part of the face the viewer
 * can see, and never crosses a step onto another tile.
 * @spec docs/features/playing-a-battle.md
 */
import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ITabletopProjection } from './tabletopProjection';

import { rotateMapPoint, standsOnPoint, TABLETOP_DEPTH } from './projection';
import { formatSvgCoordinate, hexPath, hexToPixel } from './renderHelpers';

/** Clear of the tile joint and of the rim around an occupied tile. */
const INSET = 6;
const FLAT_SIZE = HEX_SIZE * (1 - INSET / (HEX_HEIGHT / 2));
/** Beside a cliff each edge keeps this length, so the shape stays readable. */
const MIN_EDGE = HEX_SIZE * 0.35;
const ROOT3 = Math.sqrt(3);
const MIN_REACH = (MIN_EDGE * ROOT3) / 2;

/** The same mark as on level tabletop ground, for the boards without lift. */
export function flatCoverPath(
  hex: IHexCoordinate,
  partial: boolean,
  rotationStep: MapIsometricRotationStep,
): string {
  const { x, y } = hexToPixel(hex);
  return hexPath(x, y, FLAT_SIZE, partial ? rotationStep : undefined);
}

/** How far each edge lies from the middle, kept long enough to read: of a hex on
 * its flat side, with three edges in front. */
function flatSidedEdges(
  lowerRight: number,
  front: number,
  lowerLeft: number,
  back: number,
): readonly number[] {
  const right = Math.min(lowerRight, back + front - MIN_REACH);
  const left = Math.min(lowerLeft, back + front - MIN_REACH);
  const middle = Math.min(front, right + left - MIN_REACH);
  return [right, middle, left, back, back, back];
}

/** The same of a hex on its point, with two edges in front. */
function pointedEdges(
  lowerRight: number,
  lowerLeft: number,
  back: number,
): readonly number[] {
  const right = Math.min(lowerRight, lowerLeft + back - MIN_REACH);
  const left = Math.min(lowerLeft, lowerRight + back - MIN_REACH);
  const beside = (front: number) => Math.min(back, front + back - MIN_REACH);
  return [right, left, beside(left), back, back, beside(right)];
}

/** The full outline, or its viewer-facing edges for partial cover: three, or the
 * two of a hex that stands on a point. */
export function tabletopCoverPath(
  hex: IHexCoordinate,
  projection: ITabletopProjection,
  partial: boolean,
): string {
  const { rotationStep, center, contains, lift } = projection;
  const neighbours = hexNeighbors(hex);
  const onPoint = standsOnPoint(rotationStep);
  /** The edge on the ground that is the lower right one on the screen. */
  const first = -Math.floor(rotationStep);
  // Edges run clockwise from the lower right. A raised neighbour across one
  // in front slides up the screen and hides a strip of this face.
  const reach = (edge: number, share: number): number => {
    const other = neighbours[(edge + 8 + first) % 6];
    const rise = contains(other) ? Math.max(0, lift(other) - lift(hex)) : 0;
    return HEX_HEIGHT / 2 - INSET - (rise / TABLETOP_DEPTH) * share;
  };
  const back = HEX_HEIGHT / 2 - INSET;
  const edges = onPoint
    ? pointedEdges(reach(0, ROOT3 / 2), reach(1, ROOT3 / 2), back)
    : flatSidedEdges(reach(0, 0.5), reach(1, 1), reach(2, 0.5), back);
  const { x, y } = center(hex);
  const corners = Array.from(
    { length: partial ? (onPoint ? 3 : 4) : 6 },
    (_, i) => {
      const before = edges[(i + 5) % 6];
      const after = edges[i];
      const corner = rotateMapPoint(
        { x: (before + after) / ROOT3, y: after - before },
        i + first,
      );
      return `${formatSvgCoordinate(x + corner.x)},${formatSvgCoordinate(y + corner.y)}`;
    },
  );
  return `M${corners.join('L')}${partial ? '' : 'Z'}`;
}
