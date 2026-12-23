// @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md

import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

/** Side with the higher total. `rollInitiative` rerolls ties before asking. */
export function initiativeWinner(
  playerTotal: number,
  opponentTotal: number,
): GameSide {
  return opponentTotal > playerTotal ? GameSide.Opponent : GameSide.Player;
}

/** One activation per side, keeping each side's own order, then any surplus. */
export function alternatingOrder<T>(
  leading: readonly T[],
  replying: readonly T[],
): T[] {
  const order: T[] = [];
  for (let i = 0; i < Math.max(leading.length, replying.length); i++) {
    if (i < leading.length) order.push(leading[i]);
    if (i < replying.length) order.push(replying[i]);
  }
  return order;
}
