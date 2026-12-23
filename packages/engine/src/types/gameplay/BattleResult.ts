/** Interpret a recorded winner without deciding combat, contract terms or rewards.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { GameSide } from './GameSessionCoreTypes';

export const BATTLE_RESULTS = ['victory', 'defeat', 'draw'] as const;
export type BattleResult = (typeof BATTLE_RESULTS)[number];

export const BATTLE_RESULT_LABEL: Readonly<Record<BattleResult, string>> = {
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
};

export function battleResultForSide(
  winner: GameSide | 'draw',
  side: GameSide = GameSide.Player,
): BattleResult {
  if (winner === 'draw') return 'draw';
  return winner === side ? 'victory' : 'defeat';
}
