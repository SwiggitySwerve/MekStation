import type {
  IGameState,
  IStealthArmorSwitchedPayload,
} from '@/types/gameplay';

/** Holds the order until the turn ends; ordering the present setting drops it. */
export function applyStealthArmorSwitched(
  state: IGameState,
  { unitId, on }: IStealthArmorSwitchedPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit) return state;
  const present = unit.stealthArmorOn !== false;
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        pendingStealthArmorOn: on === present ? undefined : on,
      },
    },
  };
}
