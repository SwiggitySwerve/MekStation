import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { viewerSideOf } from '../GameplayLayout.types';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnInstruction } from '../turnSequence/turnPresentation';
import { BattleAction, BattleRow, BattleSection } from './BattleWindow';

/** What wins this battle and how it stands, for the one who reads it. */
export function BattleGoal({
  view,
}: {
  readonly view: IGameplayLayoutViewProps;
}): React.ReactElement {
  const { currentState, config } = view.session;
  const [expanded, setExpanded] = React.useState(false);
  const instructions = React.useId();
  const live = currentState.status !== GameStatus.Completed;
  const goal = shownBattleGoal(
    currentState,
    config.turnLimit,
    viewerSideOf(view),
  );
  return (
    <BattleSection data-testid="battle-goal-full">
      <BattleRow>
        <span>
          <strong>{goal.label}</strong>
          {live && <span>{goal.detail}</span>}
          {goal.standing && <span>{goal.standing}</span>}
        </span>
        {live && (
          <BattleAction
            label="Phase instructions"
            icon={expanded ? 'chevron-up' : 'info'}
            aria-controls={instructions}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          />
        )}
      </BattleRow>
      {live && (
        <BattleSection id={instructions} hidden={!expanded}>
          <BattleRow>
            <span>{turnInstruction(currentState, viewerSideOf(view))}</span>
          </BattleRow>
          {view.phaseQueueProjection?.blockers.length > 0 &&
            view.phaseAdvanceControl?.disabledReason && (
              <BattleRow>
                <AppIcon name="warning" size="inline" />
                <span>{view.phaseAdvanceControl.disabledReason}</span>
              </BattleRow>
            )}
        </BattleSection>
      )}
    </BattleSection>
  );
}
