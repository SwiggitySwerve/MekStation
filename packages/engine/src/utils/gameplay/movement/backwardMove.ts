/**
 * Walking backwards. A backward step costs what a forward step in the same
 * direction does (MegaMek 48fcb2f64 MoveStep.java:3293-3384), so a backward
 * move is planned as the forward move of a unit that faces the other way:
 * reverse the facing on the way in and again on the way out. Only the walk
 * goes backwards (BackwardStep.java, MoveStep.java:777), unless the unit has
 * Power Reverse, and never up or down a level (MoveStep.java:4050-4062)
 * unless the battle has the rule below. A move is backwards from start to end.
 */
import {
  type Facing,
  type IMovementCapability,
  type IMovementStep,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { getMaxMP } from './movementCapability';

export const BACKWARD_LEVEL_BLOCKED =
  'A unit cannot move backwards up or down a level';

/**
 * The optional rule, off unless switched on, under which a 'Mech may walk
 * backwards up or down one level with a piloting roll for each such step
 * (MegaMek 48fcb2f64 OptionsConstants `tacops_walk_backwards`,
 * MoveStep.java:4050-4085, MovePathHandler.java:4629-4652). MegaMek also lets
 * vehicles do it with a driving roll, which this app does not roll.
 */
export const WALK_BACKWARDS_LEVELS = 'tacops_walk_backwards';

export function oppositeFacing(facing: Facing): Facing {
  return ((facing + 3) % 6) as Facing;
}

/** The unit as its backward move is planned: facing the way it travels. */
export function backwardMover<T extends { readonly facing: Facing }>(
  unit: T,
): T {
  return { ...unit, facing: oppositeFacing(unit.facing) };
}

/** The capability under which a backward move is planned: no jump. */
export function backwardCapability(
  capability: IMovementCapability,
  optionalRules?: readonly string[],
): IMovementCapability {
  return {
    ...capability,
    jumpMP: 0,
    backward: true,
    ...(optionalRules?.includes(WALK_BACKWARDS_LEVELS) &&
    capability.movementHeatProfile === 'mek'
      ? { backwardLevels: true }
      : {}),
  };
}

/** Whether this unit may move backwards at this pace. */
export function mayMoveBackward(
  capability: IMovementCapability,
  movementType: MovementType,
): boolean {
  return (
    movementType === MovementType.Walk ||
    (movementType === MovementType.Run && capability.powerReverse === true)
  );
}

/**
 * The Power Reverse quirk of a tracked or wheeled combat vehicle: it may back
 * away at flank speed (MegaMek 48fcb2f64 BackwardStep.java:65,
 * MoveStep.java:777, Quirks.java:290). MegaMek also adds 1 to its driving
 * rolls that turn (Entity.java:8966); vehicles make none here.
 */
export function withPowerReverse(
  unit: Pick<IUnitGameState, 'unitQuirks' | 'combatState'>,
  capability: IMovementCapability,
): IMovementCapability {
  const motion =
    unit.combatState?.kind === 'vehicle'
      ? unit.combatState.state.motionType
      : undefined;
  return unit.unitQuirks?.includes('power_reverse') &&
    (motion === GroundMotionType.TRACKED || motion === GroundMotionType.WHEELED)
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
