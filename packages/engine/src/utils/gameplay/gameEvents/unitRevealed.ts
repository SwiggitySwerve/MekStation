import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type IUnitRevealedPayload,
} from '@/types/gameplay';

import { createEventBase } from './base';

/**
 * Builds the event by which a game master tells the other side of a unit. It
 * names no actor: the unit did nothing.
 */
export function createUnitRevealedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  payload: IUnitRevealedPayload,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.UnitRevealed,
      turn,
      phase,
    ),
    payload,
  };
}
