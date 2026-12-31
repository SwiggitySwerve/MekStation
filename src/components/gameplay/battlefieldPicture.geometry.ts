/**
 * Where the hexes of a `BattlefieldPicture` lie, in its own units.
 * @spec docs/features/playing-a-battle.md
 */
import { hexToPixel } from '@/constants/hexMap';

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

/** The SVG `points` of a flat-top hexagon. */
export function hexPoints(cx: number, cy: number, size = HEX_SIZE): string {
  return Array.from({ length: 6 }, (_, index) => {
    const { x, y } = corner(cx, cy, size, index);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

/** The hexes with their centres, and the viewport round them. */
export interface IPictureFrame<T> {
  readonly placed: readonly { hex: T; x: number; y: number }[];
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
}

/** Each hex with its centre, and a viewport that frames them all with padding. */
export function frameOf<T extends { readonly q: number; readonly r: number }>(
  hexes: readonly T[],
): IPictureFrame<T> {
  const placed = hexes.map((hex) => ({
    hex,
    ...hexToPixel(hex.q, hex.r, HEX_SIZE),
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
