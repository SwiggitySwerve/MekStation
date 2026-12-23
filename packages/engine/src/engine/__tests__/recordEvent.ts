/** Append an event to an interactive session, as the engine's own rules do. */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { appendEvent } from '@/utils/gameplay/gameSession';

export function recordEvent(
  session: InteractiveSession,
  event: (game: IGameSession, sequence: number) => IGameEvent,
): void {
  const context = Reflect.get(session, 'runtimeContext') as {
    setSession: (game: IGameSession) => void;
  };
  const game = session.getSession();
  context.setSession(appendEvent(game, event(game, game.events.length)));
}
