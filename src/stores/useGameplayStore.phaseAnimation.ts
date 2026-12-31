/**
 * A press that ends a phase waits for the board's animations. Every such press
 * goes through `afterPhaseAnimations`, the only owner of this state:
 *
 * | State   | Event                              | Next                       |
 * | ------- | ---------------------------------- | -------------------------- |
 * | any     | press, nothing holds the phase     | idle, runs now             |
 * | idle    | press, an animation holds it       | waiting                    |
 * | waiting | press, an animation holds it       | waiting for this one only  |
 * | waiting | the last such animation ends       | idle, runs if still current |
 * | waiting | queue reset, battle loads or changes | idle, never runs           |
 *
 * Whatever ends a wait also ends its subscriptions, so a replaced press never
 * runs. A press is current while the store holds the same battle in the same
 * phase of the same turn. One out of date is dropped: run late, it would end a
 * phase of a battle no longer on the board, or a phase nobody asked to end.
 * Reduced motion never waits.
 */
import type { InteractiveSession } from '@/engine/GameEngine';
import type { GamePhase } from '@/types/gameplay';

import { getPrefersReducedMotion } from '@/hooks/useReducedMotion';
import { beginTiming } from '@/utils/timing';

import {
  hasPhaseHoldingAnimation,
  useAnimationQueue,
} from './useAnimationQueue';

interface IPhasePress {
  readonly battle: InteractiveSession;
  readonly turn: number;
  readonly phase: GamePhase;
}

/** Ends the wait of the one press that waits, or null while idle. */
let endWait: (() => void) | null = null;

export function cancelPhaseWait(): void {
  endWait?.();
}

function pressOn(battle: InteractiveSession): IPhasePress {
  const { turn, phase } = battle.getSession().currentState;
  return { battle, turn, phase };
}

function samePress(a: IPhasePress, b: IPhasePress): boolean {
  return a.battle === b.battle && a.turn === b.turn && a.phase === b.phase;
}

/**
 * Runs `advance` for a press on `battle`: at once when nothing holds the phase,
 * otherwise after the last animation if the press is still current.
 */
export function afterPhaseAnimations(
  battle: InteractiveSession,
  battleOnBoard: () => InteractiveSession | null,
  advance: () => void,
): void {
  const press = pressOn(battle);
  const holds = hasPhaseHoldingAnimation(useAnimationQueue.getState());
  cancelPhaseWait();
  if (!holds || getPrefersReducedMotion()) {
    advance();
    return;
  }

  const queue = useAnimationQueue.getState();
  const endPause = beginTiming('pause');
  // The queue calls a copy of its listeners, so an ended wait can hear once more.
  const stop = (): boolean => {
    if (endWait !== stop) return false;
    endWait = null;
    endPause?.();
    unsubscribeComplete();
    unsubscribeReset();
    return true;
  };
  const unsubscribeReset = queue.onReset(stop);
  const unsubscribeComplete = queue.onComplete(() => {
    if (hasPhaseHoldingAnimation(useAnimationQueue.getState())) return;
    if (!stop()) return;
    if (battleOnBoard() === battle && samePress(press, pressOn(battle)))
      advance();
  });
  endWait = stop;
}
