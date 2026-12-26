/**
 * The blast-radius body of the rewind dialog.
 *
 * Split from the dialog so the confirm-in-flight state can live next to
 * the buttons without pushing that file over the presentational cap.
 */

import React, { useMemo } from 'react';

import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GameSide, IGameEvent } from '@/types/gameplay';

import { UNIDENTIFIED } from '@/components/gameplay/battleLog/replayEventLines';
import { mapUnits } from '@/components/gameplay/battleLog/replayLogRows';

import type { GmRewindPreviewOutcome } from './gmRewindPreviewPhrasing';

import { GmRewindLearned } from './GmRewindLearned';
import { describeRewindBlastRadius } from './gmRewindPreviewPhrasing';

export function RewindPreviewBody({
  descriptionId,
  outcome,
  place,
  points,
  events,
  sideNames,
  onChoosePoint,
}: {
  readonly descriptionId: string;
  readonly place: string;
  readonly outcome: Extract<GmRewindPreviewOutcome, { kind: 'preview' }>;
  readonly points: readonly IGmRewindPoint[];
  readonly events: readonly IGameEvent[];
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  readonly onChoosePoint: (revision: number) => void;
}): React.ReactElement {
  const radius = describeRewindBlastRadius(outcome, place);
  const units = useMemo(() => mapUnits(events), [events]);
  return (
    <div
      id={descriptionId}
      data-testid="gm-rewind-preview-blast-radius"
      className="text-text-theme-secondary mt-2 text-xs"
    >
      <p>{radius.summary}</p>
      {outcome.learned && outcome.learned.length > 0 && (
        <GmRewindLearned
          learned={outcome.learned}
          points={points}
          sideNames={sideNames}
          unitName={(unitId) => units.get(unitId)?.name ?? UNIDENTIFIED}
          onChoosePoint={onChoosePoint}
        />
      )}
      <p className="text-text-theme-muted mt-2">
        Nothing has been changed yet.
      </p>
    </div>
  );
}
