import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

/** Side with the higher total. `rollInitiative` rerolls ties before asking. */
export function initiativeWinner(
  playerTotal: number,
  opponentTotal: number,
): GameSide {
  return opponentTotal > playerTotal ? GameSide.Opponent : GameSide.Player;
}

/**
 * One activation per side in the order given, keeping each side's own order,
 * then any surplus.
 */
export function alternatingOrder<T>(...sides: readonly (readonly T[])[]): T[] {
  const order: T[] = [];
  for (let i = 0; i < Math.max(...sides.map((side) => side.length)); i++) {
    for (const side of sides) order.push(...side.slice(i, i + 1));
  }
  return order;
}
