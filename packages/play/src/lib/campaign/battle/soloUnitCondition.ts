/** @spec openspec/specs/campaign-unit-combat-state/spec.md */
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { structureForConstruction } from '@/types/gameplay/CombatLocationHelpers';

export function soloUnitCondition(
  state: IUnitCombatState,
  maximum: Readonly<Record<string, number>>,
): IUnitCombatState {
  const currentStructurePerLocation = structureForConstruction(
    state.currentStructurePerLocation,
    maximum,
  );
  return currentStructurePerLocation === state.currentStructurePerLocation
    ? state
    : { ...state, currentStructurePerLocation };
}
