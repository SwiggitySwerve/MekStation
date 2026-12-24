import type {
  IGameEvent,
  IGameState,
  IGmCorrectionAppliedPayload,
} from '@/types/gameplay';

import { applyFacingChanged } from './actionLocking';
import { applyHeatChange } from './damageResolution';

/**
 * Sets the values a GM correction names. A unit that changes hex leaves
 * hull-down, as it does when it moves.
 */
export function applyGmCorrectionApplied(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  const payload = event.payload as IGmCorrectionAppliedPayload;
  const unit = state.units[payload.unitId];
  if (!unit) return state;

  if (payload.family === 'heat') {
    return applyHeatChange(state, {
      unitId: payload.unitId,
      amount: payload.heat - unit.heat,
      source: 'external',
      newTotal: payload.heat,
    });
  }

  const { q, r } = payload.position;
  const sameHex = unit.position.q === q && unit.position.r === r;
  const placed = {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: {
        ...unit,
        position: payload.position,
        ...(sameHex
          ? {}
          : { hullDown: false, hullDownEnteredBackwards: false }),
      },
    },
  };
  return applyFacingChanged(placed, {
    unitId: payload.unitId,
    facing: payload.facing,
    secondaryFacing: payload.secondaryFacing,
  });
}
