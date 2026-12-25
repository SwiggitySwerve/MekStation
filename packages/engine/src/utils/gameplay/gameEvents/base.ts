import type { IGameEventBase } from '@/types/gameplay';
import type { GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { classifyGameEventVisibility } from '@/utils/gameplay/gameEventVisibility';
import { generateUUID } from '@/utils/uuid';

export function generateEventId(): string {
  return generateUUID();
}

/**
 * The side an actor's id names (`player-1`), for every event a session or the
 * simulator writes. Undefined for an id without a side; a reader then falls
 * back to `sideFromUnitId` (`simulation/core/sideFromActor`).
 */
export function deriveSide(actorId: string | undefined): GameSide | undefined {
  if (!actorId) return undefined;
  return ALL_GAME_SIDES.find((side) => actorId.startsWith(`${side}-`));
}

export function createEventBase(
  gameId: string,
  sequence: number,
  type: GameEventType,
  turn: number,
  phase: GamePhase,
  actorId?: string,
): IGameEventBase {
  const side = deriveSide(actorId);
  return {
    id: generateEventId(),
    gameId,
    sequence,
    timestamp: new Date().toISOString(),
    type,
    turn,
    phase,
    actorId,
    visibility: classifyGameEventVisibility({ type }),
    ...(side !== undefined ? { side } : {}),
  };
}
