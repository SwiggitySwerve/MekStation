/**
 * Hosted sessions: foldMatchSession folds the log in process through the
 * event-log owner (hydrateGameSessionFromEvents), then serves its JSON
 * image so a live fold and a checkpointed fold are the same bytes. That
 * image is the owner's fold of its own events array, so it stays owned:
 * a recovered host's first append folds only the new event. A session
 * parsed back from JSON (a checkpoint row, transport) is not owned, and its
 * append is still reported and refolds the full log.
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/multiplayer-sync/spec.md
 */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { makeReconnectHostEvents } from '@/utils/gameplay/__tests__/gameSessionEvents.fixtures';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
  isOwnedGameSession,
} from '@/utils/gameplay/gameSession';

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

/** The JSON image: what a checkpoint row or the wire carries. */
const jsonOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The owner's full fold of the same log, as JSON. */
const foldOf = (events: readonly IGameEvent[]) =>
  jsonOf(hydrateGameSessionFromEvents('match-1', events).currentState);

function appendAll(
  session: IGameSession,
  events: readonly IGameEvent[],
): [IGameSession, string[]] {
  return recordingUnownedAppends(() => events.reduce(appendEvent, session));
}

const events = makeReconnectHostEvents();

it('serves the owned JSON image of the owner fold, byte for byte', () => {
  const projected = foldMatchSession('match-1', events.slice(0, 12));
  expect(isOwnedGameSession(projected)).toBe(true);
  // The checkpoint shape is unchanged: already its own JSON image, and
  // the same bytes as the owner's fold of the same log.
  expect(projected).toStrictEqual(jsonOf(projected));
  expect(JSON.stringify(projected)).toBe(
    JSON.stringify(
      hydrateGameSessionFromEvents('match-1', events.slice(0, 12)),
    ),
  );
});

it('appends onto a projected session without refolding, at every cut', () => {
  for (let cut = 1; cut < events.length; cut += 1) {
    const projected = foldMatchSession('match-1', events.slice(0, cut));
    const [appended, reported] = appendAll(projected, events.slice(cut));
    expect(reported).toEqual([]);
    expect(isOwnedGameSession(appended)).toBe(true);
    expect(jsonOf(appended.currentState)).toStrictEqual(foldOf(events));
  }
});

it('owns a checkpoint base plus its tail, which is refolded from events', () => {
  const base = jsonOf(foldMatchSession('match-1', events.slice(0, 8)));
  const resumed = foldMatchSession('match-1', events.slice(8, 12), base);
  expect(isOwnedGameSession(resumed)).toBe(true);
  expect(resumed.events.map((event) => event.id)).toEqual(
    events.slice(0, 12).map((event) => event.id),
  );
  const [appended, reported] = appendAll(resumed, events.slice(12));
  expect(reported).toEqual([]);
  expect(jsonOf(appended.currentState)).toStrictEqual(foldOf(events));
});

it('leaves a session parsed from JSON unowned, so its append is reported', () => {
  const parsed = jsonOf(foldMatchSession('match-1', events.slice(0, 12)));
  expect(isOwnedGameSession(parsed)).toBe(false);
  // An empty tail hands the base back untouched: never owned by the fold.
  const untouched = foldMatchSession('match-1', [], parsed);
  expect(untouched).toBe(parsed);
  expect(isOwnedGameSession(untouched)).toBe(false);

  const [first, reported] = appendAll(untouched, [events[12]]);
  expect(reported).toEqual(['match-1']);
  expect(isOwnedGameSession(first)).toBe(true);
  const [second, reportedAgain] = appendAll(first, [events[13]]);
  expect(reportedAgain).toEqual([]);
  expect(jsonOf(second.currentState)).toStrictEqual(
    foldOf(events.slice(0, 14)),
  );
});

it('does not own a projected session once its log or state is replaced', () => {
  const projected = foldMatchSession('match-1', events.slice(0, 12));
  expect(
    isOwnedGameSession({ ...projected, events: [...projected.events] }),
  ).toBe(false);
  expect(
    isOwnedGameSession({
      ...projected,
      currentState: { ...projected.currentState },
    }),
  ).toBe(false);
});
