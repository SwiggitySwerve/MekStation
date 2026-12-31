/**
 * The rows the two sides deploy on. A file of its own, so a form that offers
 * minefields does not load the battle engine for two numbers.
 */
export const PLAYER_DEPLOY_ROW = 5;
export const OPPONENT_DEPLOY_ROW = -PLAYER_DEPLOY_ROW;

/** `row`, or the edge of a board of this radius that ends before it. */
export const rowWithin = (row: number, radius: number): number =>
  Math.max(-radius, Math.min(row, radius));

/**
 * The row a side starts on, on a board of this radius: PLAYER_DEPLOY_ROW or,
 * on a smaller board, its edge. The opponent's is the same row on the other side.
 */
export function startRowOf(
  side: 'player' | 'opponent',
  radius: number,
): number {
  const row = rowWithin(PLAYER_DEPLOY_ROW, radius);
  // Subtracting from 0 keeps a row of 0 from turning into -0.
  return side === 'player' ? row : 0 - row;
}
