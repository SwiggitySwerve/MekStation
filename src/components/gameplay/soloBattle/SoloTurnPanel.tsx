/**
 * Present the initiative choice or the controls of the acting side.
 * The parent supplies the current player's pending orders.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import React, { useId } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';

import { Button } from '@/components/ui/Button';
import {
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { SoloActivationOwner } from './soloBattleBoard.model';

import { advanceLabel, turnStage } from '../turnSequence/turnPresentation';
import { InitiativeDecision } from '../turnSequence/TurnReadout';
import { AdvanceControls, OpponentControls } from './SoloBattleControls';
import { advanceDetail, panelClass } from './SoloBattlePanels';

const CONTROL_TITLE: Partial<Record<GamePhase, string>> = {
  [GamePhase.Movement]: 'Movement Orders',
  [GamePhase.WeaponAttack]: 'Weapon Attack',
  [GamePhase.PhysicalAttack]: 'Physical Attack',
};

interface ISoloTurnPanelProps {
  readonly session: IGameSession;
  readonly visibleEvents: readonly IGameEvent[];
  readonly owner: SoloActivationOwner;
  readonly onOpponent: () => void;
  readonly busy: boolean;
  readonly onAction: (action: CampaignAction) => void;
  readonly children: React.ReactNode;
}

export function SoloTurnPanel({
  session,
  visibleEvents,
  owner,
  onOpponent,
  busy,
  onAction,
  children,
}: ISoloTurnPanelProps): React.ReactElement {
  const controlsHeadingId = useId();
  const winner = pendingInitiativeWinner(session);
  const { phase, sequencedTurns: live } = session.currentState;
  const controls = (() => {
    if (winner)
      return (
        <>
          <InitiativeDecision
            turn={session.currentState.turn}
            winner={winner}
            viewer={GameSide.Player}
            events={visibleEvents}
            busy={busy}
            onChoose={(firstMover) =>
              onAction({ kind: 'AdvancePhase', firstMover })
            }
          />
          {winner === GameSide.Opponent && (
            <Button
              type="button"
              variant="primary"
              fullWidth
              className="mt-2"
              disabled={busy}
              onClick={onOpponent}
            >
              Resolve enemy choice
            </Button>
          )}
        </>
      );
    if (owner === 'opponent')
      return (
        <OpponentControls
          busy={busy}
          onOpponent={onOpponent}
          sequencedPhase={live ? phase : undefined}
        />
      );
    if (owner === 'none')
      return (
        <AdvanceControls
          busy={busy}
          label={live ? advanceLabel(session.currentState) : undefined}
          detail={live ? undefined : advanceDetail(phase)}
          onAction={onAction}
        />
      );
    return children;
  })();
  const controlsTitle = winner
    ? 'Choose activation order'
    : live && phase === GamePhase.Initiative
      ? 'Start turn'
      : live && owner === 'player'
        ? turnStage(session.currentState) + ' orders'
        : owner === 'opponent'
          ? 'Enemy Turn'
          : owner === 'player'
            ? (CONTROL_TITLE[phase] ?? 'Orders')
            : 'Phase Complete';

  return (
    <section aria-labelledby={controlsHeadingId} className={panelClass}>
      <h3
        id={controlsHeadingId}
        className="text-text-theme-primary mb-3 text-sm font-semibold"
      >
        {controlsTitle}
      </h3>
      {controls}
    </section>
  );
}
