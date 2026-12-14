import type { IHexGrid } from '@/types/gameplay';

import type { IAILanceContext } from './AILancePlanner';
import type { IAITierCoordinationParameters } from './AITierRegistry';
import type { IAIUnitState } from './types';

import { hasEngageablePlannedWeapons } from './AITargetToHitEstimate';

export function selectCoordinatedTarget({
  coordination,
  attacker,
  validTargets,
  lanceContext,
  grid,
}: {
  coordination: IAITierCoordinationParameters;
  attacker: IAIUnitState;
  validTargets: readonly IAIUnitState[];
  lanceContext?: IAILanceContext;
  grid?: IHexGrid;
}): IAIUnitState | null {
  if (!lanceContext) return null;
  if (!coordination.lanceCoordination) return null;

  const assignedId = lanceContext.plan.fireAssignment.assignments.get(
    attacker.unitId,
  );
  if (!assignedId) return null;

  const assigned = validTargets.find((t) => t.unitId === assignedId);
  if (!assigned) return null;

  if (
    !hasEngageablePlannedWeapons(
      attacker,
      assigned,
      grid !== undefined ? { grid } : undefined,
    )
  ) {
    return null;
  }

  return assigned;
}
