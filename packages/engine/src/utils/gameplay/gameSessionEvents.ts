import type { ILocalRandomStamp } from '@/lib/events/replay/LocalRandomStamp';
import type { IGameEvent, IGameSession, IGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { toCanonicalJson } from '@/utils/events/hashUtils';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import { applyEvent, deriveFoldedState } from './gameState';
import {
  describeEventLog,
  describeFoldRevision,
  foldRevisionMatches,
  type IEventPrefix,
  markNotFolded,
  NOT_FOLDED,
  readEventPrefix,
  trackEventPrefix,
  readFoldRevision,
  stampFoldRevision,
} from './gameState/foldRevision';

export class GameEventIdCollisionError extends Error {
  constructor(eventId: string) {
    super(`Game event id ${eventId} already exists with different content`);
    this.name = 'GameEventIdCollisionError';
  }
}

export class GameEventSequenceError extends Error {
  constructor(sequence: number, lastSequence: number | undefined) {
    super(
      `Game event sequence ${sequence} must be a safe integer greater than ${lastSequence ?? 'the empty log'}`,
    );
    this.name = 'GameEventSequenceError';
  }
}

/**
 * The session's `currentState` is not the fold of its event log, so an
 * incremental append would carry a state no event produced (D-8).
 */
export class GameStateRevisionError extends Error {
  constructor(sessionId: string, stamp: string, log: string) {
    super(
      `Game session ${sessionId} currentState is not the fold of its event log ` +
        `(state folded from ${stamp}; session log is ${log}); refusing to append`,
    );
    this.name = 'GameStateRevisionError';
  }
}

/**
 * This module, with createGameSession and hydrateGameSessionFromEvents in
 * gameSessionCore.ts, owns event-log mutation. Each playable session carries
 * a `currentState` stamped (gameState/foldRevision.ts) as the fold of that
 * session's very `events` array. A filtered display keeps the fold of the
 * verified opening while serving a seedless copy, so it is never owned.
 *
 * Owned: the stamp matches. A session respread with other fields
 * (`{ ...session, updatedAt }`) stays owned; one whose `events` or
 * `currentState` was replaced outside the owner, or that was rebuilt from
 * JSON or transport, is not.
 */
export function isOwnedGameSession(session: ICombatLog): boolean {
  const revision = readFoldRevision(session.currentState);
  return (
    revision !== undefined && foldRevisionMatches(revision, session.events)
  );
}

/**
 * Set by the Jest setup only (src/__tests__/helpers/unownedAppendGuard.ts),
 * which fails the test unless its file is allow-listed. Never set in dev or
 * production builds. The second argument tells the measuring collector whether
 * the unowned state still equals the fold of its log; only it calls that.
 */
const UNOWNED_APPEND_HOOK = '__MEKSTATION_UNOWNED_APPEND__';

let warnedUnownedAppend = false;

function reportUnownedAppend(session: ICombatLog): void {
  const hook = (globalThis as Record<string, unknown>)[UNOWNED_APPEND_HOOK];
  if (typeof hook === 'function') {
    hook(
      session,
      () =>
        toCanonicalJson(
          deriveFoldedState(
            session.id,
            session.events,
            session.currentState.rangedRules,
          ),
        ) === toCanonicalJson(session.currentState),
    );
    return;
  }
  if (warnedUnownedAppend) return;
  warnedUnownedAppend = true;
  logger.warn(
    `[game-session] appendEvent: session ${session.id} was not produced by the event-log owner; refolding its full event log`,
  );
}

/**
 * Identical redelivery is a no-op, including JSON-transported events with
 * reordered keys. Conflicting ids and non-increasing new sequences are
 * corruption, not retries. Gaps are allowed; only ordering is enforced here.
 * On a session the owner produced (isOwnedGameSession), the new state is the
 * held fold with only the new event applied: the reducer is a left fold, and
 * the stamp ties the held state to this very log. A session the owner did not
 * produce is reported, then refolded from its full event log. A state
 * marked as set outside the fold (markNotFolded) is refused, in every build:
 * refolding its events would silently drop whatever set it.
 */
export function appendEvent<Log extends ICombatLog>(
  session: Log,
  event: IGameEvent,
): Log;
export function appendEvent(
  session: IGameSession,
  event: IGameEvent,
): IGameSession {
  const existing = session.events.find((held) => held.id === event.id);
  if (existing) {
    if (toCanonicalJson(existing) === toCanonicalJson(event)) return session;
    throw new GameEventIdCollisionError(event.id);
  }
  const lastSequence = session.events.at(-1)?.sequence;
  if (
    !Number.isSafeInteger(event.sequence) ||
    (lastSequence !== undefined && event.sequence <= lastSequence)
  ) {
    throw new GameEventSequenceError(event.sequence, lastSequence);
  }
  if (readFoldRevision(session.currentState) === NOT_FOLDED) {
    throw new GameStateRevisionError(
      session.id,
      describeFoldRevision(NOT_FOLDED),
      describeEventLog(session.events),
    );
  }
  const events = [...session.events, event];
  let currentState: IGameState;
  if (isOwnedGameSession(session)) {
    currentState = applyEvent(session.currentState, event);
    // A no-op handler returns its input: copy it, so the held state keeps
    // its own stamp for any other append from the same session.
    if (currentState === session.currentState) {
      currentState = { ...currentState };
    }
    stampFoldRevision(currentState, events, session.events);
  } else {
    reportUnownedAppend(session);
    currentState = deriveFoldedState(
      session.id,
      events,
      session.currentState.rangedRules,
    );
  }

  return {
    ...session,
    events,
    currentState,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * The session showing `shown` for its own state, to read and choose from. An
 * append to it is refused. `shown` must be a state made for this view.
 */
export function viewSession(
  session: IGameSession,
  shown: IGameState,
): IGameSession {
  markNotFolded(shown);
  return { ...session, currentState: shown };
}

/**
 * Let `act` work on the session with `shown` for its state. Only the events it
 * appends are kept: they are folded over the session's own state, as a replay
 * folds them. `shown` must be a state made for this view.
 */
export function appendThroughView(
  session: IGameSession,
  shown: IGameState,
  act: (view: IGameSession) => IGameSession,
): IGameSession {
  stampFoldRevision(shown, session.events);
  return act({ ...session, currentState: shown })
    .events.slice(session.events.length)
    .reduce(appendEvent, session);
}

/** Check a received tail before any live append or durable write can occur. */
export function assertGameEventBatchAdmissible(
  session: IGameSession,
  events: readonly IGameEvent[],
): void {
  events.reduce(appendEvent, session);
}

export type TakeLocalDraws = () => Omit<ILocalRandomStamp, 'localBatchSize'>;

/**
 * The event-log owner may annotate a local batch with draw evidence. Only
 * those fields can change. Keep phase events and the fold revision in sync
 * without handing a caller the power to stamp an arbitrary replacement log.
 */
export class LocalEventBatchLog {
  /** Each stamped event, keyed by the unstamped event it replaced. */
  private readonly stamped = new WeakMap<IGameEvent, IGameEvent>();
  /** Strictly increasing indices stamped by this recorder while monotonic. */
  private readonly stampedAt: number[] = [];
  /** Stamps proved present when a log was adopted, inherited only on append. */
  private readonly adoptedLogs = new WeakMap<IEventPrefix, number>();
  private monotonic = true;

  private knownStamps(events: readonly IGameEvent[]): number {
    const prefix = readEventPrefix(events);
    return prefix ? (this.adoptedLogs.get(prefix) ?? 0) : 0;
  }

  /**
   * The session to hold after `next` replaces `previous`. A caller that kept
   * an earlier copy gets the stamps back. With `takeDraws`, the random consumed
   * since the last stamp goes on the first event of the new batch.
   */
  adoptLocalBatch(
    previous: IGameSession,
    next: IGameSession,
    takeDraws?: TakeLocalDraws,
  ): IGameSession {
    const held = previous.events;
    if (next.events === held) return next;
    const prefix = Math.min(held.length, next.events.length);
    let copy: IGameEvent[] | undefined;
    let prefixAligned = false;

    if (this.stampedAt.length === 0) {
      prefixAligned = true;
    } else if (
      this.monotonic &&
      this.knownStamps(held) === this.stampedAt.length
    ) {
      prefixAligned = true;
      for (
        let slot = this.knownStamps(next.events);
        slot < this.stampedAt.length;
        slot++
      ) {
        const index = itemAt(this.stampedAt, slot);
        if (index >= prefix) break;
        const event = itemAt(next.events, index);
        const kept = itemAt(held, index);
        if (event === kept) continue;
        if (this.stamped.get(event) === kept) {
          copy ??= next.events.slice();
          copy[index] = kept;
        } else {
          prefixAligned = false;
        }
      }
    } else {
      for (let index = 0; index < prefix; index++) {
        const event = itemAt(next.events, index);
        const kept = itemAt(held, index);
        if (event !== kept && this.stamped.get(event) === kept) {
          copy ??= next.events.slice();
          copy[index] = kept;
        }
      }
    }

    let events: readonly IGameEvent[] = copy ?? next.events;
    if (takeDraws) {
      events = this.stampBatch(
        held.length,
        events,
        copy,
        prefixAligned,
        takeDraws,
      );
    }
    if (prefixAligned && this.monotonic && events.length >= held.length) {
      this.adoptedLogs.set(trackEventPrefix(events), this.stampedAt.length);
    }
    if (events === next.events) return next;
    if (!isOwnedGameSession(next)) return { ...next, events };
    // Stamps are not game facts, but the state keeps its phase events: swap
    // in their stamped copies so the held fold is the fold of these events.
    const phaseEvents = next.currentState.turnEvents;
    let turnEvents: IGameEvent[] | undefined;
    for (const [index, phaseEvent] of phaseEvents.entries()) {
      const stampedEvent = this.stamped.get(phaseEvent);
      if (stampedEvent !== undefined) {
        turnEvents ??= phaseEvents.slice();
        turnEvents[index] = stampedEvent;
      }
    }
    const currentState = turnEvents
      ? { ...next.currentState, turnEvents }
      : { ...next.currentState };
    stampFoldRevision(currentState, events);
    return { ...next, events, currentState };
  }

  private stampBatch(
    from: number,
    events: readonly IGameEvent[],
    mutableCopy: IGameEvent[] | undefined,
    prefixAligned: boolean,
    takeDraws: TakeLocalDraws,
  ): readonly IGameEvent[] {
    const event = events[from];
    if (!event) return events;
    // Vehicle motive damage carries intrinsic rolls after AttackResolved.
    // Never overwrite dice already owned by a game event.
    if ((event.payload as { rolls?: unknown }).rolls !== undefined)
      return events;
    const { aiDraws, diceDraws, rolls } = takeDraws();
    const stamp: ILocalRandomStamp = {
      aiDraws,
      diceDraws,
      localBatchSize: events.length - from,
      ...(rolls?.length ? { rolls: [...rolls] } : {}),
    };
    const payload: Record<string, unknown> = {
      ...(event.payload as unknown as Record<string, unknown>),
      ...stamp,
    };
    const stamped = { ...event, payload } as unknown as IGameEvent;
    this.stamped.set(event, stamped);
    const lastStamped = this.stampedAt[this.stampedAt.length - 1] ?? -1;
    if (prefixAligned && from > lastStamped) {
      this.stampedAt.push(from);
    } else {
      this.monotonic = false;
    }
    const copy = mutableCopy ?? events.slice();
    copy[from] = stamped;
    return copy;
  }
}
