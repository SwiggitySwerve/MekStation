/** Which posture orders may share a move (MegaMek 48fcb2f64). */
import type { StandUpMode } from '@/types/gameplay';

/**
 * Why the orders cannot share one move, or null. A careful stand takes the
 * whole move, and a prone 'Mech may only turn or get up
 * (MoveStep.java:2437-2445). This game also cannot turn or evade while going
 * prone, or evade into hull down without a move or a turn; MegaMek's move
 * rules accept those three.
 */
export function postureMoveRefusal(order: {
  readonly standUpMode?: StandUpMode;
  readonly goProneAttempt?: boolean;
  readonly hullDownEntryAttempt?: boolean;
  readonly evades?: boolean;
  readonly leavesHex: boolean;
  /** Turns where it stands. */
  readonly turns?: boolean;
}): string | null {
  if (order.standUpMode === 'careful' && order.leavesHex) {
    return 'Careful stand consumes the movement for this turn';
  }
  if (order.goProneAttempt) {
    if (order.leavesHex) {
      return 'Going prone ends the move; it cannot leave the hex';
    }
    if (order.turns) return 'Going prone cannot be combined with a turn';
    if (order.evades) return 'Going prone cannot be combined with Evade';
  }
  const staysPut = !order.leavesHex && !order.turns;
  if (order.hullDownEntryAttempt && order.evades && staysPut) {
    return 'Going hull down in place cannot be combined with Evade';
  }
  return null;
}
