/** The game master's warning: what players will remember after a rewind. */

import React from 'react';

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide } from '@/types/gameplay';
import type { ISideLearned } from '@/types/gameplay/FogRewind';

import { BattleAction } from '@/components/gameplay/compactBattle/BattleWindow';
import { sideName } from '@/components/gameplay/sideLook';

import { learnedLines, pointBeforeSecrets } from './gmRewindLearnedPhrasing';

export function GmRewindLearned({
  learned,
  points,
  sideNames,
  unitName,
  onChoosePoint,
}: {
  /** The sides that learned something since the point; at least one. */
  readonly learned: readonly ISideLearned[];
  readonly points: readonly IGmRewindPoint[];
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  readonly unitName: (unitId: string) => string;
  readonly onChoosePoint: (revision: number) => void;
}): React.ReactElement {
  const before = pointBeforeSecrets(learned, points);
  return (
    <div
      data-testid="gm-rewind-learned"
      className="rounded-control mt-3 border border-amber-500/50 p-3 text-xs text-amber-200"
    >
      <p>
        The battle forgets what was learned since then. The players will still
        remember it:
      </p>
      <div
        // A long list scrolls by itself, so that Rewind Battle stays in reach.
        role="group"
        aria-label="What Players Will Remember"
        tabIndex={0}
        className="mt-2 max-h-40 space-y-2 overflow-y-auto"
      >
        {learned.map((side) => (
          <div key={side.side}>
            <h5 className="font-semibold">
              {sideNames[side.side] ?? sideName(side.side)}
            </h5>
            <ul className="list-disc pl-4">
              {learnedLines(side, unitName).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {before.kind !== 'none' && (
        <p className="mt-2">
          {before.kind === 'point'
            ? 'Some of these orders were given before the point you chose, so they still stand.'
            : 'Some of these orders still stand, and the battle cannot go back to before them.'}
        </p>
      )}
      {before.kind === 'point' && (
        <BattleAction
          icon="skip-back"
          label="Go Back to Before These Orders"
          className="mt-2"
          data-testid="gm-rewind-before-secrets"
          onClick={() => onChoosePoint(before.revision)}
        />
      )}
    </div>
  );
}
