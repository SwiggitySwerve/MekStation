import {
  MovementType,
  type IGameState,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';

import { heatWithMove } from '../movement/declaredHeat';
import { unitsAfterDisplacements } from '../movement/occupancy';
import { turretFacingAfterChassisTurn } from '../vehicleFiringArc';

/**
 * Whether the unit may use the MP it has left; a skid ends the turn
 * (MovePathHandler.java:3660).
 */
export function leavesMpToUse(
  cause: IMovementInterruptedPayload['cause'],
): boolean {
  return (
    cause === 'fall' ||
    cause === 'sideslip' ||
    cause === 'mine' ||
    cause === 'probe'
  );
}

/**
 * Puts the unit where the move really ended, counts the hexes entered and the
 * kind of move reached, and moves the units that gave way.
 */
export function applyMovementInterrupted(
  state: IGameState,
  payload: IMovementInterruptedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }
  const units = unitsAfterDisplacements(state.units, payload.displaced ?? []);
  return {
    ...state,
    units: {
      ...units,
      [payload.unitId]: {
        ...unit,
        position: payload.at,
        facing: payload.facing,
        secondaryFacing: turretFacingAfterChassisTurn(unit, payload.facing),
        hexesMovedThisTurn: payload.hexesMoved,
        ...(payload.movementType !== undefined
          ? {
              movementThisTurn: payload.movementType,
              sprintedThisTurn: payload.movementType === MovementType.Sprint,
            }
          : {}),
        heat: heatWithMove(state, unit, payload.heatChange ?? 0),
        ...(payload.cause === 'skid' ? { skiddedThisTurn: true } : {}),
        ...(payload.roadBonusLost ? { roadBonusLost: true } : {}),
        // A move cut short never reaches the drop that was to end it.
        ...(unit.goingProne ? { goingProne: undefined } : {}),
        // A screen told of the order after the fall would otherwise stand it up.
        ...(payload.cause === 'fall' ? { prone: true } : {}),
        // A jump ends the turn where it lands (MovePathHandler.java:1882).
        ...(leavesMpToUse(payload.cause) &&
        payload.mpSpent !== undefined &&
        unit.movementThisTurn !== MovementType.Jump
          ? {
              movingOnAfterFall: {
                mpSpent: payload.mpSpent,
                hexesMoved: payload.hexesMoved,
                ...(payload.cause === 'mine' ? { mine: true as const } : {}),
                ...(payload.cause === 'probe' ? { probe: true as const } : {}),
              },
            }
          : {}),
      },
    },
  };
}
