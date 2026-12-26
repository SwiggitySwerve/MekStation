import { useMemo, useRef } from 'react';

import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { minefieldEventFor } from '@/lib/battle-session/hiddenMinefields';
import { isSecretOrder } from '@/lib/battle-session/sealedChoices';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import {
  GameEventType,
  type GameSide,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
} from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  redactEventsForViewer,
  type IFogEventCheckpoint,
} from '@/utils/gameplay/fogEventProjection';
import {
  isGhostTargetChoice,
  withoutGhostTarget,
} from '@/utils/gameplay/ghostTargetState';
import { isOccupancyDisclosingMovementRejection } from '@/utils/gameplay/movementRejectionDisclosure';

const SAFE_MOVEMENT_REJECTION_REASON: IMovementInvalidPayload['reason'] =
  'InvalidPath';
const SAFE_MOVEMENT_REJECTION_DETAILS =
  'Movement is not legal. Change the route or destination and try again.';

// Copies keyed by the stored event, so every render shows the same object.
const displayCopies = new WeakMap<IGameEvent, IGameEvent>();

/**
 * A display-only copy of a movement rejection that could name a hidden
 * occupant's hex. It keeps the move the viewer asked for and drops the
 * reason, details and path cost; the stored event is never touched.
 */
function displayMovementRejection(event: IGameEvent): IGameEvent {
  if (event.type !== GameEventType.MovementInvalid) return event;
  const payload = event.payload as IMovementInvalidPayload;
  if (!isOccupancyDisclosingMovementRejection(payload.reason, payload.details))
    return event;
  const cached = displayCopies.get(event);
  if (cached) return cached;
  const safePayload: IMovementInvalidPayload = {
    unitId: payload.unitId,
    from: payload.from,
    to: payload.to,
    facing: payload.facing,
    movementType: payload.movementType,
    reason: SAFE_MOVEMENT_REJECTION_REASON,
    details: SAFE_MOVEMENT_REJECTION_DETAILS,
  };
  const copy: IGameEvent = { ...event, payload: safePayload };
  displayCopies.set(event, copy);
  return copy;
}

export function displayMovementRejections(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  let shown: IGameEvent[] | null = null;
  events.forEach((event, index) => {
    const display = displayMovementRejection(event);
    if (display === event) return;
    shown ??= events.slice();
    shown[index] = display;
  });
  return shown ?? events;
}

/**
 * The events without the refused moves of units the viewer does not command.
 * A refused move changed nothing, so it concerns only the player who tried it.
 */
export function withoutOthersRefusedMoves(
  events: readonly IGameEvent[],
  commands: (unitId: string) => boolean,
): readonly IGameEvent[] {
  const others = (event: IGameEvent) =>
    event.type === GameEventType.MovementInvalid &&
    !commands((event.payload as IMovementInvalidPayload).unitId);
  return events.some(others)
    ? events.filter((event) => !others(event))
    : events;
}

/**
 * The events without the other side's secret orders. In a battle without fog
 * the player reads the whole log, which would name the hex before a shell
 * lands or demolition charges go off. Of a ghost target it says only that the
 * unit has chosen, and of hidden mines what the viewer's side knows. After the
 * battle nothing is kept back.
 */
export function withoutEnemySecrets(
  events: readonly IGameEvent[],
  units: IGameSession['units'],
  viewerSide: GameSide,
): readonly IGameEvent[] {
  if (hasCommittedGameEnded(events)) return events;
  const enemy = (event: IGameEvent) =>
    (isSecretOrder(event) || isGhostTargetChoice(event)) &&
    units.find(({ id }) => id === event.actorId)?.side !== viewerSide;
  const reader = { audience: viewerSide, sides: battleSides(units) };
  const shown = events.flatMap((event) => {
    if (enemy(event))
      return isSecretOrder(event) ? [] : [withoutGhostTarget(event)];
    return minefieldEventFor(event, reader) ?? [];
  });
  const same =
    shown.length === events.length &&
    shown.every((event, index) => event === events[index]);
  return same ? events : shown;
}

/**
 * The event list the live battle page may show its viewer. Fog off: the
 * session's events, unchanged. Fog on: `redactEventsForViewer`, with the
 * same viewer, side owners and grid as the token projection, and movement
 * rejections that could disclose a hidden occupant shown as a safe copy. The
 * battle itself refuses a move, so a battle that arrives as a view needs the
 * safe copy too. After the battle nothing is kept back.
 */
export function useFogRedactedEvents(
  session: Pick<
    IGameSession,
    'id' | 'events' | 'config' | 'sideOwners' | 'currentState'
  >,
  viewerPlayerId: string,
  grid: IHexGrid | null,
): readonly IGameEvent[] {
  const checkpointRef = useRef<IFogEventCheckpoint | null>(null);
  const fogOfWar = session.config.fogOfWar === true;
  const isView = session.currentState.fogView !== undefined;
  const optionalRules = session.config.optionalRules;
  const { id: gameId, events, sideOwners } = session;
  return useMemo(() => {
    if (!fogOfWar || hasCommittedGameEnded(events)) return events;
    // The events of a view are already the viewer's.
    if (isView) return displayMovementRejections(events);
    const checkpoint = redactEventsForViewer(
      events,
      {
        gameId,
        viewerPlayerId,
        sideOwners: sideOwners ?? null,
        grid,
        ...(optionalRules !== undefined ? { optionalRules } : {}),
      },
      checkpointRef.current,
    );
    // A pure function of the event prefix and viewer, so keeping it from a
    // render React discards is still correct for the next one.
    checkpointRef.current = checkpoint;
    return displayMovementRejections(checkpoint.delivered);
  }, [
    events,
    fogOfWar,
    gameId,
    grid,
    isView,
    optionalRules,
    sideOwners,
    viewerPlayerId,
  ]);
}
