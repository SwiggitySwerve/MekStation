/** @spec openspec/specs/game-session-management/spec.md */
import {
  appendEvent,
  GameEventIdCollisionError,
  GameEventSequenceError,
} from '@/utils/gameplay/gameSession';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  isOwnedGameSession,
  LocalEventBatchLog,
} from '@/utils/gameplay/gameSessionEvents';

import { makeReconnectHostEvents } from './gameSessionEvents.fixtures';

describe('appendEvent admission', () => {
  const events = makeReconnectHostEvents();
  const session = hydrateGameSessionFromEvents('match-1', events.slice(0, 12));

  it('keeps the fold and copies only draw evidence from a local recorder', () => {
    const next = appendEvent(session, events[12]);
    const before = JSON.stringify(next);
    const draws = {
      aiDraws: 1,
      diceDraws: 2,
      rolls: [3, 4],
      localBatchSize: 99,
      unitId: 'foreign-unit',
      extra: 'not a game fact',
    };
    const adopted = new LocalEventBatchLog().adoptLocalBatch(
      session,
      next,
      () => draws,
    );
    draws.rolls[0] = 6;
    expect(JSON.stringify(next)).toBe(before);
    expect(adopted.events[12]).toStrictEqual({
      ...events[12],
      payload: {
        ...events[12].payload,
        aiDraws: 1,
        diceDraws: 2,
        localBatchSize: 1,
        rolls: [3, 4],
      },
    });
    expect(isOwnedGameSession(next)).toBe(true);
    expect(isOwnedGameSession(adopted)).toBe(true);
    expect(adopted.currentState).toEqual(
      hydrateGameSessionFromEvents(session.id, adopted.events).currentState,
    );
  });

  it('returns the original session for identical old-event redelivery', () => {
    const before = JSON.stringify(session);
    for (const event of session.events) {
      const transported = JSON.parse(JSON.stringify(event)) as typeof event;
      expect(appendEvent(session, transported)).toBe(session);
    }
    expect(JSON.stringify(session)).toBe(before);
  });

  it('ignores object key order, including nested payload keys', () => {
    const event = session.events[4];
    const reordered = {
      ...event,
      payload: Object.fromEntries(Object.entries(event.payload).reverse()),
    };
    expect(appendEvent(session, reordered)).toBe(session);
  });

  it.each(['payload', 'sequence', 'timestamp'] as const)(
    'rejects a conflicting id with changed %s before mutation',
    (field) => {
      const event = session.events[4];
      const collision = {
        ...event,
        ...(field === 'payload'
          ? { payload: { ...event.payload, newTotal: 999 } }
          : field === 'sequence'
            ? { sequence: 99 }
            : { timestamp: 'different' }),
      };
      expect(() => appendEvent(session, collision)).toThrow(
        GameEventIdCollisionError,
      );
      expect(session.events).toEqual(events.slice(0, 12));
    },
  );

  it.each([0, 10, 11, NaN, Infinity, 11.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects a new id at invalid or non-increasing sequence %s',
    (sequence) => {
      expect(() => appendEvent(session, { ...events[12], sequence })).toThrow(
        GameEventSequenceError,
      );
      expect(session.events).toHaveLength(12);
    },
  );

  it.each([12, 15])(
    'accepts a new increasing event at %s and derives it once',
    (sequence) => {
      const event = { ...events[12], sequence };
      const next = appendEvent(session, event);
      expect(next.events).toEqual([...session.events, event]);
      expect(next.currentState.units['unit-1'].pendingPSRs).toEqual([]);
      expect(appendEvent(next, event)).toBe(next);
    },
  );
});
