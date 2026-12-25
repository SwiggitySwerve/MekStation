import type {
  IGameEvent,
  IGameState,
  IUnitControlChangedPayload,
} from '@/types/gameplay';

import { updateUnitState } from './unitStatePatch';

/** Records the player who commands the unit from this event on. */
export function applyUnitControlChanged(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  const { unitId, controllerPlayerId } =
    event.payload as IUnitControlChangedPayload;
  const held = state.reinforcements?.[unitId];
  if (held)
    return {
      ...state,
      reinforcements: {
        ...state.reinforcements,
        [unitId]: { ...held, unit: { ...held.unit, controllerPlayerId } },
      },
    };
  return updateUnitState(state, unitId, (unit) => ({
    ...unit,
    controllerPlayerId,
  }));
}
