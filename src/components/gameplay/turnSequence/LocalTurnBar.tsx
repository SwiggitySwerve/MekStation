import React from 'react';

import {
  GameSide,
  type IGameSession,
  type IGameEvent,
  type TacticalActionHandler,
} from '@/types/gameplay';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { recordedUnitName } from '../recordedUnitName';
import { useNamedBattle } from '../unitDesignNames';
import { attackPassReason, EARLY_MELEE_GUIDANCE } from './turnPresentation';
import { InitiativeDecision, VolleyReview } from './TurnReadout';

interface ILocalTurnProps {
  readonly session: IGameSession;
  readonly events: readonly IGameEvent[];
  /** Null for a watcher, who has no side. */
  readonly viewer: GameSide | null;
  readonly activeUnitId: string | null;
  readonly busy: boolean;
  readonly floatingResults?: boolean;
  readonly names: Readonly<Record<string, string>>;
  readonly weaponNames: Readonly<Record<string, string>>;
  readonly onAction: TacticalActionHandler;
}
export function LocalTurnBar({
  session,
  events,
  viewer,
  activeUnitId,
  busy,
  floatingResults,
  names,
  weaponNames,
  onAction,
}: ILocalTurnProps): React.ReactElement {
  const state = session.currentState;
  const winner = pendingInitiativeWinner(session);
  if (winner)
    return (
      <InitiativeDecision
        turn={state.turn}
        events={events}
        winner={winner}
        viewer={viewer}
        busy={busy}
        onChoose={(firstMover) => onAction('choose-order', { firstMover })}
      />
    );
  const guidance =
    attackPassReason(state, activeUnitId, viewer) ??
    (isEarlyPhysical(state) ? EARLY_MELEE_GUIDANCE : null);
  return (
    <>
      {guidance && (
        <p className="text-tactical-text-secondary px-3 py-2 text-xs">
          {guidance}
        </p>
      )}
      <VolleyReview
        collapsible={floatingResults}
        state={state}
        events={events}
        names={names}
        weaponNames={weaponNames}
      />
    </>
  );
}

/** The last volley of a battle that is over, when nothing is hidden any more. */
export function CompletedVolley({
  session,
}: {
  readonly session: IGameSession;
}): React.ReactElement | null {
  const { units } = useNamedBattle(session);
  const names = Object.fromEntries(
    units.map((unit) => [unit.id, recordedUnitName(unit.name || unit.unitRef)]),
  );
  return (
    <VolleyReview
      state={session.currentState}
      events={session.events}
      names={names}
    />
  );
}
