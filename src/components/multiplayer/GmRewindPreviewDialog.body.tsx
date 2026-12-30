/** Where the battle can go back to and what players will remember. */

import React, { useMemo } from 'react';

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import { UNIDENTIFIED } from '@/components/gameplay/battleLog/replayEventLines';
import { mapUnits } from '@/components/gameplay/battleLog/replayLogRows';
import { AppIcon } from '@/components/ui/AppIcon';

import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import { GmRewindLearned } from './GmRewindLearned';
import { rewindPointTurns } from './gmRewindPointLabels';

/** The native picker owns input. Its visible label wraps and includes the turn. */
export function RewindPointPicker({
  id,
  target,
  points,
  events,
  disabled,
  onChoosePoint,
}: {
  readonly id: string;
  readonly target: IGmRewindPoint;
  readonly points: readonly IGmRewindPoint[];
  readonly events: readonly IGameEvent[];
  readonly disabled: boolean;
  readonly onChoosePoint: (revision: number) => void;
}): React.ReactElement {
  const turns = useMemo(
    () => rewindPointTurns(points, events),
    [points, events],
  );
  const turn = turns.find(({ points: listed }) =>
    listed.some(({ revision }) => revision === target.revision),
  );
  const point = turn?.points.find(
    ({ revision }) => revision === target.revision,
  );
  const inFull = turn && point && `${turn.label}, ${point.label}`;
  return (
    <label className="focus-within:outline-tactical-text-strong relative flex min-h-11 items-center gap-1 text-sm focus-within:outline-2 focus-within:-outline-offset-2">
      <span id={id} className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {inFull}
      </span>
      <AppIcon name="chevron-down" size="inline" />
      <select
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        aria-label="Go Back To"
        aria-describedby={id}
        data-testid="gm-rewind-point"
        value={target.revision}
        disabled={disabled}
        onChange={(event) => onChoosePoint(Number(event.target.value))}
      >
        {turns.map((turn) => (
          <optgroup key={turn.label} label={turn.label}>
            {turn.points.map((point) => (
              <option key={point.revision} value={point.revision}>
                {point.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function RewindPreviewBody({
  outcome,
  points,
  events,
  sideNames,
  onChoosePoint,
}: {
  readonly outcome: Extract<GmRewindPreviewOutcome, { kind: 'preview' }>;
  readonly points: readonly IGmRewindPoint[];
  readonly events: readonly IGameEvent[];
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  readonly onChoosePoint: (revision: number) => void;
}): React.ReactElement | null {
  const units = useMemo(() => mapUnits(events), [events]);
  return outcome.learned?.length ? (
    <GmRewindLearned
      learned={outcome.learned}
      points={points}
      sideNames={sideNames}
      unitName={(unitId) => units.get(unitId)?.name ?? UNIDENTIFIED}
      onChoosePoint={onChoosePoint}
    />
  ) : null;
}
