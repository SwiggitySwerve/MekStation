import type { IAircraftCrashedPayload, IGameState } from '@/types/gameplay';

import { onTheGround } from '../aerospace/flightState';
import { unitsAfterDisplacements } from '../movement/occupancy';

/** The aircraft lies where it came down, and whoever was there has moved. */
export function applyAircraftCrashed(
  state: IGameState,
  { unitId, position, displacements, gearHit }: IAircraftCrashedPayload,
): IGameState {
  const units = unitsAfterDisplacements(state.units, displacements ?? []);
  const unit = units[unitId];
  if (unit?.combatState?.kind !== 'aero') return state;
  return {
    ...state,
    units: {
      ...units,
      [unitId]: {
        ...unit,
        position,
        combatState: {
          kind: 'aero',
          state: onTheGround(unit.combatState.state, { gearHit }),
        },
      },
    },
  };
}
