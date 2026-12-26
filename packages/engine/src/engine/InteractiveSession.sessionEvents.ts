import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { getBrowserPage } from '@/utils/browserPage';
import {
  applyBattlefieldWreckTerrainForSessionEvents,
  terrainChangedPayloadFromBattlefieldWreckResult,
} from '@/utils/gameplay/battlefieldWreckTerrain';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import { createPendingOutcomePublication } from './combatOutcomeJournal';
import {
  getInteractiveSessionHost,
  persistMatchEvent,
  type IInteractiveMatchLog,
} from './InteractiveSession.host';
import { reportMatchLogDivergence } from './InteractiveSession.persistence';

export function appendAndPersistInteractiveSessionEvent(
  context: IInteractiveSessionRuntimeContext,
  event: IGameEvent,
): void {
  const sessionBeforeEvent = context.getSession();
  const updated = appendEvent(sessionBeforeEvent, event);
  (context.adoptSession ?? context.setSession)(updated);
  // A reconnect may append committed events without resolving a phase.
  // Project the folded override, including any earlier explicit elevation.
  applyChangedSessionTerrain(context.grid, sessionBeforeEvent, updated);
  applyBattlefieldWreckTerrainForNewInteractiveSessionEvents(
    context,
    sessionBeforeEvent,
  );
}

export function persistNewInteractiveSessionEvents(
  context: IInteractiveSessionRuntimeContext,
  sessionBeforeEvents: IGameSession,
): void {
  const matchLog = getInteractiveSessionHost()?.matchLog;
  if (getBrowserPage() === undefined || !matchLog) return;
  if (context.hasMatchLogDiverged()) return;

  const session = context.getSession();
  const previousMatchId = sessionBeforeEvents.matchId ?? sessionBeforeEvents.id;
  const currentMatchId = session.matchId ?? session.id;
  if (currentMatchId !== previousMatchId) return;
  const prefixIsUnchanged = sessionBeforeEvents.events.every(
    (event, index) => session.events[index] === event,
  );
  if (!prefixIsUnchanged) {
    context.markMatchLogDiverged();
    reportMatchLogDivergence(
      new Error('Interactive session event history is not append-only'),
    );
    return;
  }

  const newEvents = session.events.slice(sessionBeforeEvents.events.length);
  for (const event of newEvents) {
    persistInteractiveSessionMatchLogEvent(context, event, matchLog);
  }
}

export function applyBattlefieldWreckTerrainForNewInteractiveSessionEvents(
  context: IInteractiveSessionRuntimeContext,
  sessionBeforeEvents: IGameSession,
): void {
  const session = context.getSession();
  const newEvents = session.events.slice(sessionBeforeEvents.events.length);
  const results = applyBattlefieldWreckTerrainForSessionEvents(
    context.grid,
    sessionBeforeEvents,
    newEvents,
    context.tonnageByUnit,
  );
  for (const result of results) {
    const payload = terrainChangedPayloadFromBattlefieldWreckResult(result);
    if (payload === null) continue;

    const current = context.getSession();
    const event = createTerrainChangedEvent(
      current.id,
      current.events.length,
      current.currentState.turn,
      current.currentState.phase,
      payload,
    );
    context.setSession(appendEvent(current, event));
  }
}

function persistInteractiveSessionMatchLogEvent(
  context: IInteractiveSessionRuntimeContext,
  event: IGameEvent,
  matchLog: IInteractiveMatchLog,
): void {
  const session = context.getSession();
  const matchId = session.matchId ?? session.id;
  void persistMatchEvent(
    matchId,
    event,
    matchLog,
    event.type === GameEventType.GameEnded
      ? createPendingOutcomePublication(matchId, event)
      : undefined,
  ).catch((error: unknown) => {
    context.markMatchLogDiverged();
    reportMatchLogDivergence(error);
  });
}
