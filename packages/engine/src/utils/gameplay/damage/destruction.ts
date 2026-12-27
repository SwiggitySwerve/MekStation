import type { IDestructionCheckResult, IUnitDamageState } from './types';

import { PILOT_DEATH_WOUND_THRESHOLD } from './constants';
import { isLocationDestroyed } from './helpers';

function getFatalLocationCause(
  state: IUnitDamageState,
): 'head_destroyed' | 'ct_destroyed' | undefined {
  if (isLocationDestroyed(state, 'head')) {
    return 'head_destroyed';
  }
  if (isLocationDestroyed(state, 'center_torso')) {
    return 'ct_destroyed';
  }
  return undefined;
}

export function checkUnitDestruction(
  state: IUnitDamageState,
): IDestructionCheckResult {
  if (state.destroyed) {
    return {
      state,
      destroyed: true,
      cause: state.destructionCause ?? 'damage',
    };
  }

  const cause =
    state.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD
      ? 'pilot_death'
      : getFatalLocationCause(state);
  if (cause !== undefined) {
    const newState: IUnitDamageState = {
      ...state,
      destroyed: true,
      destructionCause: cause,
    };
    return { state: newState, destroyed: true, cause };
  }

  return { state, destroyed: false };
}
