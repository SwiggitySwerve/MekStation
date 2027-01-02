/**
 * Where the hexes of a `BattlefieldPicture` lie, in its own units.
 * @spec docs/features/playing-a-battle.md
 */
import { hexToPixel } from '@/constants/hexMap';

import { rotateMapPoint, standsOnPoint } from './HexMapDisplay/projection';

/** Centre to corner of a preview hex (smaller than the main map). */
export const HEX_SIZE = 14;

/** Corner `index` of a flat-top hex, counted clockwise from the right. */
export function corner(
  cx: number,
  cy: number,
  size: number,
  index: number,
): { x: number; y: number } {
  const angle = (Math.PI / 3) * index;
  return {
    x: cx + size * Math.cos(angle),
    y: cy + size * Math.sin(angle),
  };
}

/**
 * The SVG `points` of a hexagon on a board turned `turn` times by 60 degrees:
 * flat-top after whole turns, on a point after half ones.
 */
export function hexPoints(
  cx: number,
  cy: number,
  size = HEX_SIZE,
  turn = 0,
): string {
  return Array.from({ length: 6 }, (_, index) => {
    const { x, y } = corner(cx, cy, size, index + (turn % 1));
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

/** The lower third of the hex that `hexPoints` draws, as SVG `points`. */
export function lowerThirdPoints(cx: number, cy: number, turn = 0): string {
  if (standsOnPoint(turn)) {
    // Upright sides from a third of the height to the corners, then the point.
    const side = corner(0, 0, HEX_SIZE, 0.5);
    return [
      [cx - side.x, cy + HEX_SIZE / 3],
      [cx + side.x, cy + HEX_SIZE / 3],
      [cx + side.x, cy + side.y],
      [cx, cy + HEX_SIZE],
      [cx - side.x, cy + side.y],
    ]
      .map(([x, y]) => `${x!.toFixed(2)},${y!.toFixed(2)}`)
      .join(' ');
  }
  // The bottom edge, and the height of a third of the way up to the top.
  const bottom = corner(cx, cy, HEX_SIZE, 1).y;
  const top = cy + (bottom - cy) / 3;
  // The side slopes from half a hex at the foot to a whole one at the middle.
  const half = HEX_SIZE - HEX_SIZE / 6;
  return [
    [cx - half, top],
    [cx + half, top],
    [cx + HEX_SIZE / 2, bottom],
    [cx - HEX_SIZE / 2, bottom],
  ]
    .map(([x, y]) => `${x!.toFixed(2)},${y!.toFixed(2)}`)
    .join(' ');
}

/** The hexes with their centres, and the viewport round them. */
export interface IPictureFrame<T> {
  readonly placed: readonly { hex: T; x: number; y: number }[];
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Each hex with its centre, on a board turned `turn` times by 60 degrees, and a
 * viewport that frames them all with padding.
 */
export function frameOf<T extends { readonly q: number; readonly r: number }>(
  hexes: readonly T[],
  turn: number,
): IPictureFrame<T> {
  const placed = hexes.map((hex) => ({
    hex,
    ...rotateMapPoint(hexToPixel(hex.q, hex.r, HEX_SIZE), turn),
  }));
  const xs = placed.map(({ x }) => x);
  const ys = placed.map(({ y }) => y);
  const padding = HEX_SIZE * 2;
  const minX = Math.min(...xs) - padding;
  const minY = Math.min(...ys) - padding;
  const width = Math.max(...xs) + padding - minX;
  const height = Math.max(...ys) + padding - minY;
  return {
    placed,
    viewBox: `${minX} ${minY} ${width} ${height}`,
    width,
    height,
  };
}
