import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';

import type { IFixedPhaseEventContext } from './eventContext';

import { createEventBase } from './base';

/** The event that ends a declared move early, in the Movement phase. */
export function createMovementInterruptedEvent(
  input: IFixedPhaseEventContext & {
    readonly payload: IMovementInterruptedPayload;
  },
): IGameEvent {
  const { gameId, payload, sequence, turn } = input;
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementInterrupted,
      turn,
      GamePhase.Movement,
      payload.unitId,
    ),
    payload,
  };
}
