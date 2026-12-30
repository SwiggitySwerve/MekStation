/** Shared by the saved match, victory screen and post-battle report.
 */
import type { LogKind } from '@/components/ui/LogKind';
import type { IGameSession } from '@/types/gameplay';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import {
  BATTLE_RESULT_LABEL,
  battleResultForSide,
  type BattleResult,
} from '@/types/gameplay/BattleResult';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { battleEndLabel } from '@/utils/gameplay/postBattleReport';

import { lobbySideName, sideName, type LobbySideNames } from '../sideLook';
import { battleOutcomeLabel } from '../turnSequence/turnPresentation';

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
  return Object.hasOwn(END_KINDS, reason) ? END_KINDS[reason] : 'battle';
}

/** The board can receive an older save with an unrecognised reason. Never
 * print a stored code as the explanation of a result. */
export function fallbackEndLabel(reason: string): string {
  if (reason === 'aborted') return 'Battle Aborted';
  if (reason === 'withdrawal') return 'Withdrawal';
  return 'Battle logged';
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

/** A device with multiple sides has no single viewer, just like a spectator.
 * The recorded result and event log always keep the named side. */
export function boardResult(
  session: IGameSession,
  side: GameSide | null,
  names?: LobbySideNames,
) {
  const end = session.currentState.result;
  if (!end) return undefined;
  const { winner } = end;
  const sides = battleSides(session.units);
  const named = battleOutcomeLabel(winner, sides, names);
  const banner = battleResultBanner(
    winner,
    side ?? (winner === 'draw' ? undefined : winner),
  );
  const { reason } = end;
  const lost = banner.result === 'defeat';
  const showWinner = lost && isFreeForAll(sides);
  const label =
    reason === 'objective' || reason === 'concede' || reason === 'destruction'
      ? battleEndLabel(
          { winner, reason, units: session.units, log: session.events },
          // “Charlie wins · No units left” would describe the winner.
          showWinner && reason === 'destruction' ? 'victory' : banner.result,
        )
      : reason === 'turn_limit'
        ? 'Round limit reached'
        : fallbackEndLabel(reason);
  const kind = battleEndKind(label, reason, banner.result);
  const personal = side !== null && winner !== 'draw';
  let why = label;
  if (reason === 'destruction' && lost && !showWinner) why = 'No units left';
  if (!side && winner !== 'draw' && !isFreeForAll(sides)) {
    const other = sides.find((item) => item !== winner);
    if (other) {
      const opponent = lobbySideName(other, sides, names);
      if (kind === 'concede') why = `${opponent} conceded`;
      if (kind === 'withdrawal') why = `${opponent} withdrew`;
      if (kind === 'crippled') why = `${opponent} crippled`;
    }
  }
  return {
    named,
    stage: personal ? (lost ? 'You lost' : 'You won') : named,
    icon:
      winner === 'draw'
        ? 'draw'
        : !personal
          ? null
          : lost
            ? 'defeat'
            : 'trophy',
    heading: side || winner === 'draw' ? banner.label : 'Battle Over',
    kind,
    reason: showWinner ? `${named} · ${why}` : why,
  } as const;
}

export type BoardResult = NonNullable<ReturnType<typeof boardResult>>;
