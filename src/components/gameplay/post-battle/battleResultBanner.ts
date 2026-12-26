/** Shared by the saved match, victory screen and post-battle report.
 */
import type { LogKind } from '@/components/ui/LogKind';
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

const END_KINDS: Readonly<Record<string, LogKind>> = {
  destruction: 'destroyed',
  concede: 'concede',
  turn_limit: 'timeUp',
  withdrawal: 'withdrawal',
  aborted: 'aborted',
};

/**
 * The icon for why a battle ended. The label names the endings a reason code
 * does not: a withdrawal, a crippled force, a custom objective not met, and a
 * concession that a free-for-all reads as the last side standing. A match with
 * no recorded reason gets the battle icon.
 */
export function battleEndKind(
  label: string,
  reason: string,
  result: BattleResult,
): LogKind {
  if (label.includes('Withdr')) return 'withdrawal';
  if (label.includes('Crippled')) return 'crippled';
  if (label.endsWith('Not Met')) return 'objectiveMissed';
  if (label === 'Last side standing') return 'destroyed';
  if (reason === 'objective') return result === 'draw' ? 'draw' : 'objective';
  return END_KINDS[reason] ?? 'battle';
}

/** Which side won a free-for-all; a battle of two says enough without it. */
export function freeForAllWinner(report: {
  readonly winner: GameSide | 'draw';
  readonly units: readonly { readonly side: GameSide }[];
}): string | null {
  const sides = battleSides(report.units);
  if (report.winner === 'draw' || !isFreeForAll(sides)) return null;
  return sideName(report.winner, sides);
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
