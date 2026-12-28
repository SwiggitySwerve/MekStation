import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IMovementInvalidPayload,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

type ICreateMovementInvalidEventInput = Omit<IGameplayEventContext, 'phase'> &
  IMovementInvalidPayload;

export function createMovementInvalidEvent(
  input: ICreateMovementInvalidEventInput,
): IGameEvent {
  const {
    details,
    facing,
    from,
    gameId,
    heatGenerated,
    movementType,
    mpCost,
    reason,
    sequence,
    to,
    turn,
    unitId,
  } = input;
  const payload: IMovementInvalidPayload = {
    unitId,
    from,
    to,
    facing,
    movementType,
    reason,
    details,
    mpCost,
    heatGenerated,
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementInvalid,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload,
  };
}
