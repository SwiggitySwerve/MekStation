/**
 * Walking backwards. A backward step costs what a forward step in the same
 * direction does (MegaMek 48fcb2f64 MoveStep.java:3293-3384), so a backward
 * move is planned as the forward move of a unit that faces the other way:
 * reverse the facing on the way in and again on the way out. Only the walk
 * goes backwards, and the run of a vehicle with Power Reverse
 * (BackwardStep.java:65, MoveStep.java:777), never up or down a level
 * (MoveStep.java:4050-4062). A move is backwards from start to end.
 */
import {
  type Facing,
  type IMovementCapability,
  type IMovementStep,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';

import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers/catalog';
import { getMaxMP } from './movementCapability';

export const BACKWARD_LEVEL_BLOCKED =
  'A unit cannot move backwards up or down a level';

export function oppositeFacing(facing: Facing): Facing {
  return ((facing + 3) % 6) as Facing;
}

/** The unit as its backward move is planned: facing the way it travels. */
export function backwardMover<T extends { readonly facing: Facing }>(
  unit: T,
): T {
  return { ...unit, facing: oppositeFacing(unit.facing) };
}

/** The capability under which only a level walk is offered. */
export function backwardCapability(
  capability: IMovementCapability,
): IMovementCapability {
  return { ...capability, jumpMP: 0, backward: true };
}

/** The capability, marked for a unit that may also run backwards. */
export function withPowerReverse(
  unit: Pick<IUnitGameState, 'unitQuirks'>,
  capability: IMovementCapability,
): IMovementCapability {
  return hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.POWER_REVERSE)
    ? { ...capability, powerReverse: true }
    : capability;
}

/** Whether the unit has a walk at all that could go backwards. */
export function canWalkBackwards(capability: IMovementCapability): boolean {
  return getMaxMP(backwardCapability(capability), MovementType.Walk) > 0;
}

/** A step of the planned forward move as the unit really makes it. */
export function backwardStep(step: IMovementStep): IMovementStep {
  switch (step.kind) {
    case 'forward':
      return { ...step, direction: 'backward' };
    case 'lateral':
      // MoveStepType.java:191-198.
      return {
        ...step,
        direction:
          step.direction === 'left' ? 'left-backwards' : 'right-backwards',
      };
    case 'turn':
      return {
        ...step,
        fromFacing: oppositeFacing(step.fromFacing),
        toFacing: oppositeFacing(step.toFacing),
      };
    default:
      return step;
  }
}
