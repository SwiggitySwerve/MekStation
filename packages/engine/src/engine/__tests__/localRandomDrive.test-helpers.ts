/**
 * How the local random suites drive an AI-only battle, and what of its log
 * any continuation from the same streams has to decide the same way.
 */
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import type { InteractiveSession } from '../InteractiveSession';

export function step(session: InteractiveSession): void {
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.advancePhase();
}

export function drive(
  session: InteractiveSession,
  steps: number,
): InteractiveSession {
  for (let i = 0; i < steps && !session.isGameOver(); i++) step(session);
  return session;
}

/** Events without ids, wall clock or local stamps: what any continuation decides. */
export function decided(events: readonly IGameEvent[]): unknown {
  return events.map(
    ({ id: _id, timestamp: _t, gameId: _g, payload, ...rest }) => {
      const {
        aiDraws,
        rolls,
        diceDraws: _dice,
        localBatchSize: _size,
        ...canonical
      } = payload as unknown as Record<string, unknown>;
      return {
        ...rest,
        payload:
          aiDraws === undefined && rolls !== undefined
            ? { ...canonical, rolls }
            : canonical,
      };
    },
  );
}
