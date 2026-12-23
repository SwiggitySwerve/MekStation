/**
 * P1 guard: appendEvent folds only the new event onto an owned session's
 * held state (isOwnedGameSession), so that state must never change after it
 * is stamped, and every other session must still take A6's refold path.
 */
import { isDeepStrictEqual } from 'node:util';

import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';
import {
  appendEvent,
  assertGameEventBatchAdmissible,
  GameStateRevisionError,
  isOwnedGameSession,
} from '@/utils/gameplay/gameSession';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  markNotFolded,
  stampFoldRevision,
} from '@/utils/gameplay/gameState/foldRevision';

import { makeReconnectHostEvents } from '../gameSessionEvents.fixtures';

const UNOWNED_APPEND_HOOK = '__MEKSTATION_UNOWNED_APPEND__';
const hooks = globalThis as Record<string, unknown>;

/** Run `body` with appendEvent's unowned reporter recording session ids. */
function recordingUnownedAppends<T>(body: () => T): [T, string[]] {
  const installed = hooks[UNOWNED_APPEND_HOOK];
  const reported: string[] = [];
  hooks[UNOWNED_APPEND_HOOK] = (session: IGameSession) =>
    reported.push(session.id);
  try {
    return [body(), reported];
  } finally {
    hooks[UNOWNED_APPEND_HOOK] = installed;
  }
}

const events = makeReconnectHostEvents();
const base = (length = 12): IGameSession =>
  hydrateGameSessionFromEvents('match-1', events.slice(0, length));
const foldOf = (session: IGameSession) =>
  deriveState(session.id, session.events);
const equalsItsFold = (session: IGameSession) =>
  isDeepStrictEqual(session.currentState, foldOf(session));

/** TurnEnded's handler returns its input state unchanged. */
function turnEnded(session: IGameSession, id?: string): IGameEvent {
  const last = session.events.at(-1)!;
  return {
    ...last,
    id: id ?? `turn-ended-${last.sequence + 1}`,
    sequence: last.sequence + 1,
    type: GameEventType.TurnEnded,
    payload: {},
  } as IGameEvent;
}

describe('incremental append on an owned session', () => {
  it('stays owned and equal to the full fold after every append of a chain', () => {
    let session = base(1);
    for (const event of events.slice(1)) {
      expect(isOwnedGameSession(session)).toBe(true);
      session = appendEvent(session, event);
      expect(equalsItsFold(session)).toBe(true);
    }
  });

  it('folds only the new event onto the held state, never the whole log', () => {
    const session = base();
    // No event writes this field, so a refold of the log would drop it.
    const held = { ...session.currentState, foldProbe: 'held' } as IGameState;
    stampFoldRevision(held, session.events);
    const owned = { ...session, currentState: held };
    expect(isOwnedGameSession(owned)).toBe(true);
    for (const event of [events[12], turnEnded(owned)]) {
      const next = appendEvent(owned, event);
      expect(Reflect.get(next.currentState, 'foldProbe')).toBe('held');
    }
  });

  it('deep-freezes every folded state under Jest, so an in-place edit throws at the edit', () => {
    const session = appendEvent(base(), events[12]);
    const unitId = Object.keys(session.currentState.units)[0];
    expect(Object.isFrozen(session.currentState)).toBe(true);
    expect(Object.isFrozen(session.currentState.units[unitId])).toBe(true);
    expect(() => {
      (session.currentState as { turn: number }).turn += 1;
    }).toThrow(TypeError);
    expect(() => {
      (session.currentState.units[unitId] as { heat: number }).heat = 99;
    }).toThrow(TypeError);
  });

  it('freezes the events array a state is stamped with under Jest, so an in-place write throws', () => {
    const extra = { ...events[12], id: 'in-place', sequence: 99 };
    for (const session of [base(), appendEvent(base(), events[12])]) {
      expect(Object.isFrozen(session.events)).toBe(true);
      const log = session.events as IGameEvent[];
      expect(() => log.push(extra)).toThrow(TypeError);
      expect(() => log.splice(0, 1)).toThrow(TypeError);
      expect(() => {
        log[0] = extra;
      }).toThrow(TypeError);
      expect(() => {
        log.length = 1;
      }).toThrow(TypeError);
      expect(isOwnedGameSession(session)).toBe(true);
    }
  });

  it('leaves the held state untouched for sibling appends, including after a no-op event', () => {
    const session = base();
    const held = session.currentState;
    const heldImage = JSON.stringify(held);

    const afterNoOp = appendEvent(session, turnEnded(session));
    // The no-op handler returned its input; the result is a stamped copy.
    expect(afterNoOp.currentState).not.toBe(held);
    expect(isOwnedGameSession(afterNoOp)).toBe(true);
    expect(isOwnedGameSession(session)).toBe(true);

    const sibling = appendEvent(session, events[12]);
    expect(isOwnedGameSession(sibling)).toBe(true);
    expect(equalsItsFold(sibling)).toBe(true);
    expect(equalsItsFold(afterNoOp)).toBe(true);
    expect(
      equalsItsFold(appendEvent(afterNoOp, { ...events[12], sequence: 13 })),
    ).toBe(true);

    expect(session.currentState).toBe(held);
    expect(JSON.stringify(held)).toBe(heldImage);
    expect(equalsItsFold(session)).toBe(true);
  });

  it('admits a batch without touching the session, then appends it to the full fold', () => {
    const session = base();
    const held = session.currentState;
    expect(() =>
      assertGameEventBatchAdmissible(session, [
        events[12],
        turnEnded({ ...session, events: [...session.events, events[12]] }),
      ]),
    ).not.toThrow();
    expect(session.events).toHaveLength(12);
    expect(session.currentState).toBe(held);
    const next = appendEvent(session, events[12]);
    expect(equalsItsFold(next)).toBe(true);
  });
});

describe('every other session still takes the A6 path', () => {
  it('refuses a state marked as set outside the fold, before any fold', () => {
    const session = base();
    const marked = { ...session, currentState: { ...session.currentState } };
    markNotFolded(marked.currentState);
    const [, reported] = recordingUnownedAppends(() => {
      expect(() => appendEvent(marked, events[12])).toThrow(
        GameStateRevisionError,
      );
    });
    expect(reported).toEqual([]);
  });

  it('refolds a log with an earlier event rewritten under the held state', () => {
    const session = base();
    expect(session.events[4].type).toBe(GameEventType.HeatGenerated);
    const rewritten: IGameSession = {
      ...session,
      events: session.events.map((event, index) =>
        index === 4
          ? ({
              ...event,
              payload: { ...event.payload, newTotal: 99 },
            } as IGameEvent)
          : event,
      ),
    };
    expect(rewritten.events.at(-1)).toBe(session.events.at(-1));
    const [next, reported] = recordingUnownedAppends(() =>
      appendEvent(rewritten, events[12]),
    );
    expect(reported).toEqual(['match-1']);
    expect(equalsItsFold(next)).toBe(true);
    expect(next.events[4]).toBe(rewritten.events[4]);
  });

  it('refolds a copied or truncated log, and a JSON-transported session', () => {
    const session = base();
    const cases: IGameSession[] = [
      { ...session, events: [...session.events] },
      { ...session, events: session.events.slice(0, -1) },
      JSON.parse(JSON.stringify(session)) as IGameSession,
    ];
    for (const unowned of cases) {
      const next = events.find(
        (event) => event.sequence > unowned.events.at(-1)!.sequence,
      )!;
      const [appended, reported] = recordingUnownedAppends(() =>
        appendEvent(unowned, next),
      );
      expect(reported).toEqual(['match-1']);
      expect(equalsItsFold(appended)).toBe(true);
      expect(isOwnedGameSession(appended)).toBe(true);
    }
  });
});
