import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

export const seats = [
  { slotIndex: 0, name: 'Pilot Pat', gunnery: 3, piloting: 4 },
  { slotIndex: 2, name: 'Tech Tess', gunnery: 5, piloting: 6 },
] as const;

export function stateFor(
  configuration: MechConfiguration,
  tonnage: number,
  crewSeats?: UnitState['crewSeats'],
): UnitState {
  return {
    ...createDefaultUnitState({
      id: '0b9d8e6a-39a1-4cc6-84a4-1d7a6f8a7c10',
      name: 'Crew Fixture',
      tonnage,
      techBase: TechBase.INNER_SPHERE,
    }),
    configuration,
    ...(crewSeats ? { crewSeats } : {}),
  };
}
const identity = (state: UnitState) => ({
  id: state.id,
  chassis: 'Crew Fixture',
  variant: 'CF-1',
  era: Era.RENAISSANCE,
});
export const save = (state: UnitState) =>
  serializeCustomUnitState(state, identity(state));
