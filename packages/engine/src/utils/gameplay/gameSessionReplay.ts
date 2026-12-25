import type { IGameSession, IGameState } from '@/types/gameplay';

import { deriveState } from './gameState';

export function replayToSequence(
  session: IGameSession,
  sequence: number,
): IGameState {
  const eventsUpTo = session.events.filter(
    (event) => event.sequence <= sequence,
  );
  return deriveState(session.id, eventsUpTo);
}
