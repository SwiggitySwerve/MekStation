import type { IPlannedMovement } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';

import { MovementType } from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';

interface MovementPlanMetrics {
  readonly movementType: MovementType;
  readonly mpCost: number;
  readonly jumpHexes?: number;
}

export function createMovementPlan(
  movementType: MovementType,
  selected: ISelectedUnitProjection | null,
): IPlannedMovement | null {
  if (!selected) return null;

  return {
    unitId: selected.id,
    destination: selected.state.position,
    facing: selected.state.facing,
    movementType,
    path: [],
  };
}

export function isMovementPlanReady(
  plannedMovement: IPlannedMovement | null,
  selected: ISelectedUnitProjection | null,
): boolean {
  if (!plannedMovement || !selected) return false;
  return !hexEquals(plannedMovement.destination, selected.state.position);
}

export function movementPlanMetrics(
  plannedMovement: IPlannedMovement | null,
): MovementPlanMetrics {
  const movementType = plannedMovement?.movementType ?? MovementType.Walk;
  const mpCost = plannedMovement?.mpCost ?? plannedMovement?.path.length ?? 0;

  return {
    movementType,
    mpCost,
    jumpHexes: movementType === MovementType.Jump ? mpCost : undefined,
  };
}
