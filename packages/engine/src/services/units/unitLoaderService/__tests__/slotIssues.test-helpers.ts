import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';

/** The slot issues of a loaded unit, without the tonnage-based context. */
export const issuesFor = (state: UnitState) =>
  getEquipmentSlotIssues(
    state.equipment,
    state.configuration,
    state.engineType,
    state.engineRating,
    state.gyroType,
    state.armActuators,
    state.cockpitType,
  );
