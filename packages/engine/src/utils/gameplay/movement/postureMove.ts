/** Which posture orders may share a move (MegaMek 48fcb2f64). */
import {
  MovementType,
  type IMovementCapability,
  type StandUpMode,
} from '@/types/gameplay';

import { canUnitGoProne } from '../gameSessionProne';
import { isMekStyleHullDownExitCapability } from './hullDownExit';

/**
 * Why the orders cannot share one move, or null. A careful stand takes the
 * whole move, and a prone 'Mech may only turn or get up
 * (MoveStep.java:2437-2445). A hull-down unit goes prone only where it is.
 * Turns and Evade go with going prone and going hull down (MoveStep.java:2248-2257, :2872-2897).
 */
export function postureMoveRefusal(order: {
  readonly standUpMode?: StandUpMode;
  readonly goProneAttempt?: boolean;
  readonly leavesHex: boolean;
  readonly hullDown?: boolean;
}): string | null {
  if (order.standUpMode === 'careful' && order.leavesHex) {
    return 'Careful stand consumes the movement for this turn';
  }
  if (order.goProneAttempt && order.leavesHex && order.hullDown) {
    return 'A hull-down unit goes prone in its own hex';
  }
  return null;
}

/**
 * The unit as its move finds it. A move that ends prone lies down out of hull
 * down, so it never gets up first: going prone costs nothing there
 * (GoProneStep.java:55-59) and each turn is paid (TurnStep.java:76-99).
 */
export function moverBeforeProne<T extends { readonly hullDown?: boolean }>(
  unit: T,
  goesProne: boolean | undefined,
): T {
  return goesProne && unit.hullDown ? { ...unit, hullDown: false } : unit;
}

/**
 * Why the move cannot end with the drop, or null. Only a 'Mech that is up and
 * free drops prone (MoveStep.java:2865-2874), for 1 MP (GoProneStep.java:55-59);
 * from hull down it is free where the unit lies.
 */
export function goProneRefusal(order: {
  readonly unit: Parameters<typeof canUnitGoProne>[0] & {
    readonly hullDown?: boolean;
  };
  readonly capability: IMovementCapability;
  readonly movementType: MovementType;
  /** The unit turns where it lies before it is prone. */
  readonly turns: boolean;
}): string | null {
  const { unit, movementType } = order;
  if (unit.prone) return 'Unit is already prone';
  const mekStyle = isMekStyleHullDownExitCapability(order.capability);
  if (!unit.hullDown) {
    if (movementType === MovementType.Jump) return 'A jump cannot end prone';
    if (movementType === MovementType.Stationary) {
      return 'Going prone takes 1 MP';
    }
    return mekStyle && canUnitGoProne(unit)
      ? null
      : "Only a 'Mech that is free to move may go prone";
  }
  if (
    order.turns
      ? movementType === MovementType.Stationary ||
        movementType === MovementType.Jump
      : movementType !== MovementType.Stationary &&
        movementType !== MovementType.Evade
  ) {
    return order.turns
      ? 'Turning before going prone takes a walk, a run or Evade'
      : 'Go Prone from hull-down is a stationary posture action';
  }
  return mekStyle
    ? null
    : 'Hull-down go-prone is only available for Mek-style movement';
}
