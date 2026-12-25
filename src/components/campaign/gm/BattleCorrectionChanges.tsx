import React from 'react';

import type {
  BattleWinner,
  CorrectedUnitFate,
  ICorrectableBattle,
} from '@/types/campaign/BattleCorrection';

import { KindSign } from '@/components/ui/LogKind';
import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { plural } from '@/utils/formatting/plural';

import { winnerOf } from './BattleCorrectionHistory';

/** The choices of one battle; what is left out stays as it was recorded. */
export interface IDraft {
  readonly winner?: BattleWinner;
  readonly units: Readonly<Record<string, CorrectedUnitFate>>;
  readonly pilotHits: Readonly<Record<string, number>>;
}
export const hitsLabel = (hits: number): string =>
  hits >= MAX_WOUNDS ? 'Killed' : plural(hits, 'hit');

/** What the game master changes, one line each. */
export function changesOf(
  battle: ICorrectableBattle,
  draft: IDraft,
): { readonly key: string; readonly line: React.ReactNode }[] {
  const units = battle.units.flatMap((unit) => {
    const fate = draft.units[unit.unitId];
    const hits = draft.pilotHits[unit.unitId];
    const pilot = unit.pilotName ?? unit.name;
    return [
      ...(fate
        ? [
            {
              key: `${unit.unitId}-unit`,
              line: (
                <>
                  {unit.name}:{' '}
                  {fate === 'destroyed' ? (
                    <KindSign kind="destroyed" word="destroyed" />
                  ) : unit.company ? (
                    'as it entered the battle'
                  ) : (
                    'got away'
                  )}
                </>
              ),
            },
          ]
        : []),
      ...(hits !== undefined
        ? [
            {
              key: `${unit.unitId}-pilot`,
              line:
                hits >= MAX_WOUNDS ? (
                  <>
                    {pilot}: <KindSign kind="killed" word="killed" />
                  </>
                ) : (
                  <>
                    {pilot}: {hits}{' '}
                    <KindSign
                      kind="wounded"
                      word={hits === 1 ? 'hit' : 'hits'}
                    />
                  </>
                ),
            },
          ]
        : []),
    ];
  });
  if (draft.winner === undefined) return units;
  const { kind, label } = winnerOf(draft.winner);
  return [
    { key: 'winner', line: <KindSign kind={kind} word={label} /> },
    ...units,
  ];
}
