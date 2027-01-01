/**
 * The rows the two sides deploy on. A file of its own, so a form that offers
 * minefields does not load the battle engine for two numbers.
 */
import type { IHexCoordinate } from '@/types/gameplay';

import type { IBoardSize } from './boardShape';

export const PLAYER_DEPLOY_ROW = 5;
export const OPPONENT_DEPLOY_ROW = -PLAYER_DEPLOY_ROW;

/**
 * Rows from the front to a hex, on the half of a side: 1 for the player's, in
 * the south, -1 for the enemy's. The front is the middle row of a hexagon and of
 * a rectangle. Below 0 on the other side's half.
 */
export const rowsFromFront = (side: number, { r }: IHexCoordinate): number =>
  r * side;

/** `row`, or the edge of a board of this radius that ends before it. */
export const rowWithin = (row: number, radius: number): number =>
  Math.max(-radius, Math.min(row, radius));

/** Rows behind the start row of a rectangle. */
const ROWS_BEHIND_START = 2;

/**
 * The row a side starts on: on a hexagon PLAYER_DEPLOY_ROW or, on a smaller
 * one, its edge; on a rectangle near its end. The opponent's is the same row on
 * the other side.
 */
export function startRowOf(
  side: 'player' | 'opponent',
  { radius, halfWidth }: IBoardSize,
): number {
  const row =
    halfWidth === undefined
      ? rowWithin(PLAYER_DEPLOY_ROW, radius)
      : radius - ROWS_BEHIND_START;
  // Subtracting from 0 keeps a row of 0 from turning into -0.
  return side === 'player' ? row : 0 - row;
}
