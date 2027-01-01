import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { getBrowserPage, hasIndexedDB } from '@/utils/browserPage';
import {
  applyBattlefieldWreckTerrainForSessionEvents,
  terrainChangedPayloadFromBattlefieldWreckResult,
} from '@/utils/gameplay/battlefieldWreckTerrain';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import { createPendingOutcomePublication } from './combatOutcomeJournal';
import {
  getInteractiveSessionHost,
  MATCH_TAKEN_ERROR,
  persistMatchEvent,
  type IInteractiveMatchLog,
} from './InteractiveSession.host';
import { reportMatchLogDivergence } from './InteractiveSession.persistence';

/** How long a result waits for a log that cannot be read, again and again. */
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;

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
  const session = context.getSession();
  if (context.hasMatchLogDiverged()) {
    const added = session.events.slice(sessionBeforeEvents.events.length);
    if (
      context.getFailedSave() === 'failed' &&
      added.some(({ type }) => type === GameEventType.GameEnded)
    )
      context.noteEndingSave(settleUnsavedEnding(context, matchLog));
    return;
  }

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
  const ends = event.type === GameEventType.GameEnded;
  const saved = saveEvent(matchId, event, matchLog).then(
    () => undefined,
    (error: unknown) => {
      context.markMatchLogDiverged();
      const taken = error instanceof Error && error.name === MATCH_TAKEN_ERROR;
      context.noteFailedSave(taken ? 'taken' : 'failed');
      reportMatchLogDivergence(error);
      return ends && !taken
        ? settleUnsavedEnding(context, matchLog)
        : undefined;
    },
  );
  if (ends) context.noteEndingSave(saved);
}

/** An ending is saved with its result, which is owed until it is counted. */
function saveEvent(
  matchId: string,
  event: IGameEvent,
  matchLog: IInteractiveMatchLog,
): Promise<unknown> {
  return persistMatchEvent(
    matchId,
    event,
    matchLog,
    event.type === GameEventType.GameEnded
      ? createPendingOutcomePublication(matchId, event)
      : undefined,
  );
}

/**
 * For an ending that is not stored, because its save or one before it failed.
 * Two tabs can both be there, and only the log can settle which one counts:
 *
 * - it has an event of another tab: that one went on, and this end is void;
 * - it cannot be read: nobody knows, so the result waits until it can be;
 * - it ends with this tab's own events: what is missing is saved after them, in
 *   one write, which also stops every other tab. When there is still no room,
 *   the result is given all the same, for it is nowhere else.
 */
async function settleUnsavedEnding(
  context: IInteractiveSessionRuntimeContext,
  matchLog: IInteractiveMatchLog,
): Promise<void> {
  const { events, id, matchId = id } = context.getSession();
  let saveAgain = true;
  for (let wait = FIRST_WAIT_MS; ; ) {
    let stored: readonly IGameEvent[];
    try {
      stored = await matchLog.getEventsForMatch(matchId);
    } catch (error) {
      // Without a database there is no log, and no other tab either.
      if (!hasIndexedDB()) return;
      logger.warn('The result waits: the match log cannot be read', error);
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, LONGEST_WAIT_MS);
      continue;
    }
    const last = stored.at(-1);
    // A battle that was deleted meanwhile does not come back.
    if (!last) return;
    const at = events.findIndex((event) => event.id === last.id);
    if (at < 0) return context.noteFailedSave('taken');
    if (!saveAgain) return;
    saveAgain = false;
    const saves = events
      .slice(at + 1)
      .map((event) => saveEvent(matchId, event, matchLog));
    const results = await Promise.allSettled(saves);
    if (results.every(({ status }) => status === 'fulfilled')) return;
    // Refused or no room: the log tells which.
  }
}
