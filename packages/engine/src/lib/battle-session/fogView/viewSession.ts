/** The battle as one audience knows it, in the shape every screen reads. */
import type { IFogView } from '@/types/gameplay/FogView';
import type {
  IGameEvent,
  IGameSession,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

/** The opening as this player knows it: the log's names and map come from it. */
function knownOpening(gameId: string, view: IFogView): IGameEvent {
  return {
    id: `${gameId}:shown:opening`,
    gameId,
    sequence: 0,
    timestamp: view.createdAt,
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {
      ...view.opening,
      config: view.config,
      units: Object.values(view.roster),
    },
  };
}

/** The view and the events shown so far, as a session. */
export function viewSession(
  gameId: string,
  view: IFogView,
  shown: readonly IGameEvent[],
): IGameSession {
  return hydrateGameSessionFromEvents(
    gameId,
    [
      knownOpening(gameId, view),
      ...shown.map((event, index) => ({ ...event, sequence: index + 1 })),
    ],
    { view: view.state as unknown as IGameState },
  );
}
