import React from 'react';

import {
  GameSide,
  type IGameSession,
  type IGameEvent,
  type TacticalActionHandler,
} from '@/types/gameplay';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { resolveLocalFogPlayerId } from '@/utils/gameplay/viewerVisibility';

import { useFogRedactedEvents } from '../GameplayLayout.fogEvents';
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

/** Use the same event redaction as the live board, including on victory. */
export function CompletedVolley({
  session,
  viewer = GameSide.Player,
}: {
  readonly session: IGameSession;
  readonly viewer?: GameSide;
}): React.ReactElement | null {
  const grid = React.useMemo(
    () =>
      session.config.fogOfWar ? createRecoveredGridFromSession(session) : null,
    [session],
  );
  const events = useFogRedactedEvents(
    session,
    resolveLocalFogPlayerId(session.sideOwners, viewer),
    grid,
  );
  const { units } = useNamedBattle(session);
  const names = Object.fromEntries(
    units.map((unit) => [unit.id, recordedUnitName(unit.name || unit.unitRef)]),
  );
  return (
    <VolleyReview state={session.currentState} events={events} names={names} />
  );
}
