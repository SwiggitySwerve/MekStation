import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import {
  type Facing,
  type MovementType,
  type IHexCoordinate,
} from '@/types/gameplay/HexGridInterfaces';
import { createMovementInvalidEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';

export function appendInteractiveMovementInvalid(input: {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details?: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}): IGameSession {
  return appendEvent(
    input.session,
    createMovementInvalidEvent({
      gameId: input.session.id,
      sequence: input.session.events.length,
      turn: input.session.currentState.turn,
      unitId: input.unitId,
      from: input.from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
      reason: input.reason,
      details: input.details,
      mpCost: input.mpCost,
      heatGenerated: input.heatGenerated,
    }),
  );
}
