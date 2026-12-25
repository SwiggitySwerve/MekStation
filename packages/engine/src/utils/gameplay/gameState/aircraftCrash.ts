import type { IAircraftCrashedPayload, IGameState } from '@/types/gameplay';

import { unitsAfterDisplacements } from '../movement/occupancy';

/** The aircraft lies where it came down, and whoever was there has moved. */
export function applyAircraftCrashed(
  state: IGameState,
  { unitId, position, displacements }: IAircraftCrashedPayload,
): IGameState {
  const units = unitsAfterDisplacements(state.units, displacements ?? []);
  const unit = units[unitId];
  if (unit?.combatState?.kind !== 'aero') return state;
  const { flight: _, outOfControl: __, ...held } = unit.combatState.state;
  return {
    ...state,
    units: {
      ...units,
      [unitId]: {
        ...unit,
        position,
        combatState: {
          kind: 'aero',
          state: {
            ...held,
            altitude: 0,
            currentVelocity: 0,
            nextVelocity: 0,
            airborneState: 'grounded',
            cameDown: true,
          },
        },
      },
    },
  };
}
