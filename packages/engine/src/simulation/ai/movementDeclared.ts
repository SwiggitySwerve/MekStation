import { GameEventType } from '@/types/gameplay';

import type { IMovementEvent } from './AIPlayerEvents';
import type { IAIUnitState, IMove } from './types';

/** The order for a move the computer chose. */
export function movementDeclared(
  unit: IAIUnitState,
  move: IMove,
): IMovementEvent {
  return {
    type: GameEventType.MovementDeclared,
    payload: {
      unitId: unit.unitId,
      from: unit.position,
      to: move.destination,
      facing: move.facing,
      movementType: move.movementType,
      ...(move.backward ? { backward: true } : {}),
      ...(move.avoidsBuildings ? { avoidsBuildings: true } : {}),
      ...(move.avoidsIce ? { avoidsIce: true } : {}),
      mpUsed: move.mpCost,
      heatGenerated: move.heatGenerated,
    },
  };
}
