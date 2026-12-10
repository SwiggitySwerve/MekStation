/**
 * Hosted sessions under P1: foldMatchSession's JSON round-trip leaves the
 * projected session unstamped, so its first append is reported unowned and
 * refolds the full log, as on main. That refold is stamped, so the next
 * append on the same in-memory session is owned and folds only the new event.
 */
import { isDeepStrictEqual } from 'node:util';

import type { IGameSession } from '@/types/gameplay';

import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { makeReconnectHostEvents } from '@/utils/gameplay/__tests__/gameSessionEvents.fixtures';
import { appendEvent, isOwnedGameSession } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';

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

const equalsItsFold = (session: IGameSession) =>
  isDeepStrictEqual(
    session.currentState,
    deriveState(session.id, session.events),
  );

it('refolds a projected session on its first append, then appends only the new event', () => {
  const events = makeReconnectHostEvents();
  const projected = foldMatchSession('match-1', events.slice(0, 12));
  expect(isOwnedGameSession(projected)).toBe(false);

  const [first, reported] = recordingUnownedAppends(() =>
    appendEvent(projected, events[12]),
  );
  expect(reported).toEqual(['match-1']);
  expect(isOwnedGameSession(first)).toBe(true);
  expect(equalsItsFold(first)).toBe(true);

  const [second, reportedAgain] = recordingUnownedAppends(() =>
    appendEvent(first, events[13]),
  );
  expect(reportedAgain).toEqual([]);
  expect(isOwnedGameSession(second)).toBe(true);
  expect(equalsItsFold(second)).toBe(true);
});
