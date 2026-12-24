/**
 * The Poor Performance quirk: a unit goes faster than a walk only if it spent
 * all its walking MP the turn before. MegaMek 48fcb2f64 MoveStep.java:2494-2498;
 * jumping is not affected.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';

export function hasPoorPerformance(
  unit: Pick<IUnitGameState, 'unitQuirks'>,
): boolean {
  return unit.unitQuirks?.includes('poor_performance') === true;
}

/** The capability with run and sprint held to the walk when the quirk bites. */
export function withPoorPerformance(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const walkNow = capability.walkMP - getHeatMovementPenalty(unit.heat);
  if (!hasPoorPerformance(unit) || (unit.movementMpLastTurn ?? 0) >= walkNow) {
    return capability;
  }
  const { walkMP } = capability;
  return {
    ...capability,
    runMP: walkMP,
    ...(capability.sprintMP !== undefined ? { sprintMP: walkMP } : {}),
    ...(capability.unboostedRunMP !== undefined
      ? { unboostedRunMP: walkMP }
      : {}),
  };
}
