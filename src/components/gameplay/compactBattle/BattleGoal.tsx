import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { viewerSideOf } from '../GameplayLayout.types';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnInstruction } from '../turnSequence/turnPresentation';
import { BattleRow, BattleSection } from './BattleWindow';

/** What wins this battle and how it stands, for the one who reads it. */
export function BattleGoal({
  view,
}: {
  readonly view: IGameplayLayoutViewProps;
}): React.ReactElement {
  const { currentState, config } = view.session;
  const goal = shownBattleGoal(
    currentState,
    config.turnLimit,
    viewerSideOf(view),
  );
  return (
    <BattleSection data-testid="battle-goal-full">
      <BattleRow>
        <AppIcon name="objective" size="inline" />
        <span>
          <strong>{goal.label}</strong>
          {currentState.status !== GameStatus.Completed && (
            <span>{goal.detail}</span>
          )}
          {goal.standing && <span>{goal.standing}</span>}
        </span>
      </BattleRow>
      {currentState.status !== GameStatus.Completed && (
        <BattleRow>
          <AppIcon name="info" size="inline" />
          <span>{turnInstruction(currentState, viewerSideOf(view))}</span>
        </BattleRow>
      )}
      {view.phaseQueueProjection?.blockers.length > 0 &&
        view.phaseAdvanceControl?.disabledReason && (
          <BattleRow>
            <AppIcon name="warning" size="inline" />
            <span>{view.phaseAdvanceControl.disabledReason}</span>
          </BattleRow>
        )}
    </BattleSection>
  );
}
