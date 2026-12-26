/**
 * How a unit may move in a turn it clears a jammed Rotary autocannon: it may
 * walk or stand still, but not run, sprint, evade or jump (MegaMek
 * 48fcb2f64a1b MoveStep.java:2861-2869).
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay/HexGridInterfaces';

export const CLEARING_JAM_MOVE_REASON =
  'This unit is clearing a jam: it may walk or stand still, but not run or jump';

/**
 * Whether clearing a jam costs the unit its attacks this turn, as it does
 * except under the Core house rule (MegaMek 48fcb2f64a1b
 * CoreRulesWeapons.getRACUnjamRestriction, Entity.java:11897).
 */
export function clearingTakesAttacks(
  unit: Pick<IUnitGameState, 'clearingJams' | 'coreJamClearing'>,
): boolean {
  return unit.clearingJams === true && !unit.coreJamClearing;
}

/** Why a clearing unit may not move this way, or undefined when it may. */
export function clearingJamMoveRefusal(
  unit: Pick<IUnitGameState, 'clearingJams'>,
  movementType: MovementType,
): string | undefined {
  return unit.clearingJams &&
    movementType !== MovementType.Walk &&
    movementType !== MovementType.Stationary
    ? CLEARING_JAM_MOVE_REASON
    : undefined;
}

/** A clearing unit's MP: it runs no further than it walks, and cannot jump. */
export function withJamClearingLimits(
  unit: Pick<IUnitGameState, 'clearingJams'>,
  capability: IMovementCapability,
): IMovementCapability {
  if (!unit.clearingJams) return capability;
  const { walkMP } = capability;
  return {
    ...capability,
    runMP: walkMP,
    sprintMP: walkMP,
    jumpMP: 0,
    runBarred: CLEARING_JAM_MOVE_REASON,
    evadeBarred: CLEARING_JAM_MOVE_REASON,
    ...(capability.unboostedRunMP !== undefined
      ? { unboostedRunMP: walkMP }
      : {}),
  };
}
