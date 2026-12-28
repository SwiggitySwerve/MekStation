import React from 'react';

import { GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { viewerSideOf } from '../GameplayLayout.types';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';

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
    <p data-testid="battle-goal-full">
      <strong>{goal.label}</strong>
      {currentState.status !== GameStatus.Completed && (
        <span>{goal.detail}</span>
      )}
      {goal.standing && <span>{goal.standing}</span>}
    </p>
  );
}
