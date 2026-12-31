/**
 * A press that ends a phase waits for the board's animations. Every such press
 * goes through `afterPhaseAnimations`, the only owner of this state:
 *
 * | State   | Event                              | Next                       |
 * | ------- | ---------------------------------- | -------------------------- |
 * | any     | press, nothing holds the phase     | runs now                   |
 * | idle    | press, an animation holds it       | waiting                    |
 * | waiting | the same press again               | waiting, still once        |
 * | waiting | press for another battle or phase  | waiting for the new press  |
 * | waiting | the last such animation ends       | idle, runs if still current |
 * | waiting | the queue is reset                 | idle, never runs           |
 *
 * A press is current while the store holds the same battle in the same phase of
 * the same turn. One out of date is dropped: run late, it would end a phase of
 * a battle no longer on the board, or a phase nobody asked to end. Reduced
 * motion never waits.
 */
import type { InteractiveSession } from '@/engine/GameEngine';
import type { GamePhase } from '@/types/gameplay';

import { getPrefersReducedMotion } from '@/hooks/useReducedMotion';
import { beginTiming } from '@/utils/timing';

import {
  hasPhaseHoldingAnimation,
  useAnimationQueue,
} from './useAnimationQueue';

interface PhasePress {
  readonly battle: InteractiveSession;
  readonly turn: number;
  readonly phase: GamePhase;
}

/** The press that waits, or null while idle. */
let waiting: PhasePress | null = null;

function pressOn(battle: InteractiveSession): PhasePress {
  const { turn, phase } = battle.getSession().currentState;
  return { battle, turn, phase };
}

function samePress(a: PhasePress, b: PhasePress): boolean {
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
  if (!holds || getPrefersReducedMotion()) {
    advance();
    return;
  }
  if (waiting && samePress(waiting, press)) return;
  waiting = press;

  const queue = useAnimationQueue.getState();
  const endPause = beginTiming('pause');
  const stop = () => {
    waiting = null;
    endPause?.();
    unsubscribeComplete();
    unsubscribeReset();
  };
  const unsubscribeReset = queue.onReset(stop);
  const unsubscribeComplete = queue.onComplete(() => {
    if (hasPhaseHoldingAnimation(useAnimationQueue.getState())) return;
    stop();
    if (battleOnBoard() === battle && samePress(press, pressOn(battle)))
      advance();
  });
}
