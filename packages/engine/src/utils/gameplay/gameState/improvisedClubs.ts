/**
 * Limbs lying in hexes, and the improvised club each 'Mech carries, folded from
 * the recorded events.
 */
import type {
  IGameState,
  ILocationDestroyedPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { coordToKey } from '../hexMath';

/** `state` with `change` more lost limbs in the hex `unit` stands in. */
function withLimbs(
  state: IGameState,
  unit: IGameState['units'][string],
  change: 1 | -1,
): IGameState {
  const key = coordToKey(unit.position);
  return {
    ...state,
    limbsInHex: {
      ...state.limbsInHex,
      [key]: Math.max(0, (state.limbsInHex?.[key] ?? 0) + change),
    },
  };
}

/**
 * A blown-off arm or leg stays in the hex, as does the arm a destroyed side
 * torso takes with it (TWGameManager.java:23362-23395,
 * TWDamageManager.java:1029-1056). A limb shot to nothing does not.
 */
export const leavesLimb = ({
  blownOff,
  cascadedTo,
}: ILocationDestroyedPayload): boolean =>
  !!(blownOff || cascadedTo?.endsWith('_arm'));

export function applyLimbLeftInHex(
  state: IGameState,
  payload: ILocationDestroyedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  return unit && leavesLimb(payload) ? withLimbs(state, unit, 1) : state;
}

/**
 * The club a resolution picks up, using up a limb taken from the hex, or takes
 * away when the swing lost it.
 */
export function applyClubResolution(
  state: IGameState,
  payload: IPhysicalAttackResolvedPayload,
): IGameState {
  const unit = state.units[payload.attackerId];
  if (!unit || (!payload.foundClub && !payload.clubLost)) return state;
  const { carriedClub: _previous, ...emptyHanded } = unit;
  const next = {
    ...state,
    units: {
      ...state.units,
      [unit.id]: payload.foundClub
        ? { ...emptyHanded, carriedClub: payload.foundClub }
        : emptyHanded,
    },
  };
  return payload.foundClub === 'limb' ? withLimbs(next, unit, -1) : next;
}
