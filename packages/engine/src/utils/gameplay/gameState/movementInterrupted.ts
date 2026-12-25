import {
  MovementType,
  type IGameState,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';

import { turretFacingAfterChassisTurn } from '../vehicleFiringArc';

/**
 * Puts the unit where the move really ended, counts the hexes entered, and
 * moves the units that gave way.
 */
export function applyMovementInterrupted(
  state: IGameState,
  payload: IMovementInterruptedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }
  const units = { ...state.units };
  for (const { unitId, to } of payload.displaced ?? []) {
    const other = units[unitId];
    if (other) units[unitId] = { ...other, position: to };
  }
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
        ...(payload.cause === 'skid' ? { skiddedThisTurn: true } : {}),
        // A screen told of the order after the fall would otherwise stand it up.
        ...(payload.cause === 'fall' ? { prone: true } : {}),
        // A jump ends the turn where it lands (MovePathHandler.java:1882), a
        // skid where it stops (:3660).
        ...((payload.cause === 'fall' ||
          payload.cause === 'sideslip' ||
          payload.cause === 'mine') &&
        payload.mpSpent !== undefined &&
        unit.movementThisTurn !== MovementType.Jump
          ? {
              movingOnAfterFall: {
                mpSpent: payload.mpSpent,
                hexesMoved: payload.hexesMoved,
                ...(payload.cause === 'mine' ? { mine: true as const } : {}),
              },
            }
          : {}),
      },
    },
  };
}
