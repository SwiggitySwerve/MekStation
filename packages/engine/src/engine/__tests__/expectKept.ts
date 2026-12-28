import { expect } from '@jest/globals';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';

/** The live state, a replay of the log and its stored form must all agree. */
export function expectKept(session: InteractiveSession): void {
  const { id, events, currentState } = session.getSession();
  const stored = JSON.parse(JSON.stringify(events)) as typeof events;
  expect(deriveState(id, stored).units).toEqual(currentState.units);
  expect(hydrateGameSessionFromEvents(id, stored).currentState.units).toEqual(
    currentState.units,
  );
}
