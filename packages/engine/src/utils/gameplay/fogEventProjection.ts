import {
  filterEventForPlayer,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  GameEventType,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IHexGrid,
} from '@/types/gameplay';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import {
  buildVisibilityState,
  optionalRulesEqual,
} from '@/utils/gameplay/visibility';
import { itemAt } from '@/utils/indexed';

export interface IFogEventViewer {
  readonly gameId: string;
  readonly viewerPlayerId: string;
  readonly sideOwners: IGameSession['sideOwners'] | null;
  readonly grid: IHexGrid | null;
  readonly optionalRules?: readonly string[];
}

/** Fold position after `count` events, and what the viewer got from them. */
export interface IFogEventCheckpoint {
  readonly viewer: IFogEventViewer;
  readonly count: number;
  readonly lastEvent: IGameEvent | undefined;
  readonly state: IGameState;
  readonly cache: FogOfWarVisibilityCache;
  readonly delivered: readonly IGameEvent[];
}

function sameViewer(a: IFogEventViewer, b: IFogEventViewer): boolean {
  return (
    a.gameId === b.gameId &&
    a.viewerPlayerId === b.viewerPlayerId &&
    a.sideOwners === b.sideOwners &&
    a.grid === b.grid &&
    optionalRulesEqual(a.optionalRules, b.optionalRules)
  );
}

function optionalRulesFromGameCreatedEvents(
  events: readonly IGameEvent[],
): readonly string[] | undefined {
  const created = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (!created) return undefined;
  return (created.payload as IGameCreatedPayload).config?.optionalRules;
}

/** The checkpoint covers a prefix of `events` (the log only grew since). */
function extendsCheckpoint(
  checkpoint: IFogEventCheckpoint | null,
  viewer: IFogEventViewer,
  events: readonly IGameEvent[],
): checkpoint is IFogEventCheckpoint {
  return (
    checkpoint !== null &&
    sameViewer(checkpoint.viewer, viewer) &&
    events.length >= checkpoint.count &&
    events[checkpoint.count - 1] === checkpoint.lastEvent
  );
}

/**
 * The fog-of-war view of an event log for one viewer: each event goes
 * through the multiplayer filter (`filterEventForPlayer`) against the state
 * right after it, the same fold the server's reconnect replay uses
 * (ServerMatchHostReplay), so visibility is decided at event time. Callers
 * pass the viewer and visibility inputs the token projection uses: the local
 * fog player id, the side owners and the combat grid.
 *
 * Display only: the events are never changed; a redacted event is a new
 * object. Resumes from `checkpoint` when the log only grew, and refolds
 * from the start when it was replaced or shortened (undo).
 */
export function redactEventsForViewer(
  events: readonly IGameEvent[],
  viewer: IFogEventViewer,
  checkpoint: IFogEventCheckpoint | null,
): IFogEventCheckpoint {
  const effectiveOptionalRules =
    viewer.optionalRules !== undefined
      ? viewer.optionalRules
      : optionalRulesFromGameCreatedEvents(events);
  const resume = extendsCheckpoint(checkpoint, viewer, events);
  let state = resume ? checkpoint.state : createInitialGameState(viewer.gameId);
  const cache = resume ? checkpoint.cache : new FogOfWarVisibilityCache();
  const delivered = resume ? [...checkpoint.delivered] : [];
  for (
    let index = resume ? checkpoint.count : 0;
    index < events.length;
    index++
  ) {
    const event = itemAt(events, index);
    state = applyEvent(state, event);
    const visibilityState = buildVisibilityState(state, {
      sideOwners: viewer.sideOwners,
      ...(viewer.grid ? { grid: viewer.grid } : {}),
      ...(effectiveOptionalRules !== undefined
        ? { optionalRules: effectiveOptionalRules }
        : {}),
    });
    const filtered = filterEventForPlayer(
      event,
      viewer.viewerPlayerId,
      visibilityState,
      { fogOfWar: true, cache },
    );
    if (filtered) delivered.push(filtered);
  }
  return {
    viewer,
    count: events.length,
    lastEvent: events.at(-1),
    state,
    cache,
    delivered,
  };
}
