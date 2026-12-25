/** Shared by the saved match, victory screen and post-battle report.
 */
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import {
  BATTLE_RESULT_LABEL,
  battleResultForSide,
  type BattleResult,
} from '@/types/gameplay/BattleResult';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';

import { sideName } from '../sideLook';

const colors: Record<BattleResult, string> = {
  victory: 'text-emerald-400',
  defeat: 'text-red-500',
  draw: 'text-text-theme-secondary',
};

/** Which side won a free-for-all; a battle of two says enough without it. */
export function freeForAllWinner(report: {
  readonly winner: GameSide | 'draw';
  readonly units: readonly { readonly side: GameSide }[];
}): string | null {
  const sides = battleSides(report.units);
  if (report.winner === 'draw' || !isFreeForAll(sides)) return null;
  return `${sideName(report.winner, sides)} Wins`;
}

export function battleResultBanner(
  winner: GameSide | 'draw',
  side?: GameSide,
): {
  readonly result: BattleResult;
  readonly label: string;
  readonly color: string;
} {
  const result = battleResultForSide(winner, side);
  return {
    result,
    label: BATTLE_RESULT_LABEL[result].toUpperCase(),
    color: colors[result],
  };
}
