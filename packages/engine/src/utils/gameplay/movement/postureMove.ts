/** Which posture orders may share a move (MegaMek 48fcb2f64). */
import type { StandUpMode } from '@/types/gameplay';

/**
 * Why the orders cannot share one move, or null. A careful stand takes the
 * whole move, and a prone 'Mech may only turn or get up
 * (MoveStep.java:2437-2445). Turns and Evade go with going prone and going
 * hull down (MoveStep.java:2248-2257, :2872-2897).
 */
export function postureMoveRefusal(order: {
  readonly standUpMode?: StandUpMode;
  readonly goProneAttempt?: boolean;
  readonly leavesHex: boolean;
}): string | null {
  if (order.standUpMode === 'careful' && order.leavesHex) {
    return 'Careful stand consumes the movement for this turn';
  }
  if (order.goProneAttempt && order.leavesHex) {
    return 'Going prone ends the move; it cannot leave the hex';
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
