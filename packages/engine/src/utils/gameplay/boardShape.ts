/**
 * The shape of a board: which hexes it has and which edge is which. A board is
 * a hexagon, or a rectangle whose north and south ends are rows of equal `r`,
 * as the start rows are. Code that has a grid asks the grid which hexes exist.
 */
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { hexDistance, hexesInRange } from './hexMath';

/** Both numbers must be stated, so that nobody drops the half width unseen. */
export interface IBoardSize {
  /** Rows from the middle to the north and south edge; of a hexagon its radius. */
  readonly radius: number;
  /** Hexes from the middle to the west and east side; undefined for a hexagon. */
  readonly halfWidth: number | undefined;
}

export type BoardEdge = 'north' | 'south' | 'east' | 'west';

const MIDDLE: IHexCoordinate = { q: 0, r: 0 };

/** The hexagon of a radius, for a place that knows no other shape. */
export const hexagonOf = (radius: number): IBoardSize => ({
  radius,
  halfWidth: undefined,
});

/** The size of what stores one. Without a half width it is a hexagon. */
export const sizeOf = ({
  radius,
  halfWidth,
}: {
  readonly radius: number;
  readonly halfWidth?: number;
}): IBoardSize => ({ radius, halfWidth });

/**
 * A size as it is stored. The half width stands only with a rectangle, so that
 * what is written of a hexagon stays as it was before there were any.
 */
export const storedSize = <R extends number>({
  radius,
  halfWidth,
}: {
  readonly radius: R;
  readonly halfWidth?: number;
}): { readonly radius: R; readonly halfWidth?: number } => ({
  radius,
  ...(halfWidth !== undefined && { halfWidth }),
});

/** The size of a grid. */
export const sizeOfGrid = ({ config }: Pick<IHexGrid, 'config'>): IBoardSize =>
  sizeOf(config);

/** How far a hex lies east of the middle, whatever its row. */
const eastOfMiddle = ({ q, r }: IHexCoordinate): number => q + r / 2;

export function isOnBoard(
  { radius, halfWidth }: IBoardSize,
  hex: IHexCoordinate,
): boolean {
  return halfWidth === undefined
    ? hexDistance(hex, MIDDLE) <= radius
    : Math.abs(hex.r) <= radius && Math.abs(eastOfMiddle(hex)) <= halfWidth;
}

/** Every hex of the board, by `q` and then by `r`. */
export function boardHexes(size: IBoardSize): readonly IHexCoordinate[] {
  const { radius, halfWidth } = size;
  if (halfWidth === undefined) return hexesInRange(MIDDLE, radius);
  const hexes: IHexCoordinate[] = [];
  const farthest = Math.floor(halfWidth + radius / 2);
  for (let q = -farthest; q <= farthest; q++)
    for (let r = -radius; r <= radius; r++)
      if (isOnBoard(size, { q, r })) hexes.push({ q, r });
  return hexes;
}

/**
 * Steps from a hex of the board to an edge, 0 on it. The west and east edge of
 * a rectangle are the last hex of each row; those of a hexagon are the columns
 * `q = -radius` and `q = radius`.
 */
export function stepsToEdge(
  { radius, halfWidth }: IBoardSize,
  hex: IHexCoordinate,
  edge: BoardEdge,
): number {
  switch (edge) {
    case 'north':
      return hex.r + radius;
    case 'south':
      return radius - hex.r;
    case 'east':
      return halfWidth === undefined
        ? radius - hex.q
        : Math.floor(halfWidth - eastOfMiddle(hex));
    case 'west':
      return halfWidth === undefined
        ? hex.q + radius
        : Math.floor(halfWidth + eastOfMiddle(hex));
  }
}
