import {
  type Facing,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHexCoordinate,
  type IMovementInvalidPayload,
  type MovementType,
} from '@/types/gameplay';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

type MovementEventContext = Omit<IGameplayEventContext, 'phase'>;

interface ICreateMovementInvalidEventInput extends MovementEventContext {
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details?: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}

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
