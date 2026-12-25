import { GameEventType, MovementType } from '@/types/gameplay';

import type { IMovementEvent } from './AIPlayerEvents';
import type { IAIUnitState } from './types';

export function createVoluntaryGoProneEvent(
  unit: IAIUnitState,
): IMovementEvent {
  return {
    type: GameEventType.MovementDeclared,
    payload: {
      unitId: unit.unitId,
      from: unit.position,
      to: unit.position,
      facing: unit.facing,
      movementType: MovementType.Stationary,
      mpUsed: 1,
      heatGenerated: 0,
      steps: [
        {
          kind: 'goProne',
          index: 0,
          at: { q: unit.position.q, r: unit.position.r },
          mpCost: 1,
        },
      ],
    },
  };
}
