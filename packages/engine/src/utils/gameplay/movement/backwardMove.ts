/**
 * Walking backwards. A backward step costs what a forward step in the same
 * direction does (MegaMek 48fcb2f64 MoveStep.java:3293-3384), so a backward
 * move is planned as the forward move of a unit that faces the other way:
 * reverse the facing on the way in and again on the way out. Only the walk
 * goes backwards (BackwardStep.java, MoveStep.java:777), unless the unit has
 * Power Reverse, and never up or down a level (MoveStep.java:4050-4062)
 * unless the battle has the rule below, which holds for every ground unit and
 * never for more than one level. This file plans a move that is
 * backwards from start to end; `mixedMove.ts` covers one that is not.
 */
import {
  type Facing,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementStep,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { coordToKey } from '../hexMath';
import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers/catalog';
import { footing } from './fallDrop';
import { getMaxMP } from './movementCapability';
import { WALK_BACKWARDS_LEVELS } from './movementRuleIds';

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

/** Motives that are on the surface of water, not on its bed. */
const SURFACE_MODES: ReadonlySet<string> = new Set([
  'tracked',
  'wheeled',
  'hover',
  'naval',
  'hydrofoil',
]);

/**
 * How many levels a step goes up or down. A driven unit is at the hex's own
 * level; one on legs stands on the bed of the water (MoveStep.java:3830-3842
 * compares the unit's altitude in the two hexes).
 */
export function levelsBetween(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
  movementMode?: string,
): number {
  const level = (at: IHexCoordinate): number => {
    const elevation = grid.hexes.get(coordToKey(at))?.elevation ?? 0;
    return SURFACE_MODES.has(movementMode ?? '')
      ? elevation
      : footing(grid, at, elevation);
  };
  return Math.abs(level(from) - level(to));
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
    ...(optionalRules?.includes(WALK_BACKWARDS_LEVELS)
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
 * MoveStep.java:777, Quirks.java:290). Its driving rolls that turn also take
 * +1 (Entity.java:8966, `vehicleControlChecks.ts`).
 */
export function withPowerReverse(
  unit: Pick<IUnitGameState, 'unitQuirks' | 'combatState'>,
  capability: IMovementCapability,
): IMovementCapability {
  const motion =
    unit.combatState?.kind === 'vehicle'
      ? unit.combatState.state.motionType
      : undefined;
  return hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.POWER_REVERSE) &&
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
