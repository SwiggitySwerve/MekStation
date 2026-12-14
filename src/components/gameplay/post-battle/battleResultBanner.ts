/** Shared by the saved match, victory screen and post-battle report.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import {
  BATTLE_RESULT_LABEL,
  battleResultForSide,
  type BattleResult,
} from '@/types/gameplay/BattleResult';

const colors: Record<BattleResult, string> = {
  victory: 'text-emerald-400',
  defeat: 'text-red-500',
  draw: 'text-text-theme-secondary',
};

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
