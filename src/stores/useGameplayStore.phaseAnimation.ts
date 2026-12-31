/**
 * One pending phase transition can wait for the board's animations.
 * A queue reset cancels it, and reduced motion never waits.
 */
import { getPrefersReducedMotion } from '@/hooks/useReducedMotion';
import { beginTiming } from '@/utils/timing';

import {
  hasPhaseHoldingAnimation,
  useAnimationQueue,
} from './useAnimationQueue';

let pendingPhaseAdvance = false;

export function shouldWaitForAnimations(): boolean {
  const isActive = hasPhaseHoldingAnimation(useAnimationQueue.getState());
  if (!isActive || getPrefersReducedMotion()) {
    pendingPhaseAdvance = false;
    return false;
  }
  return true;
}

export function waitForAnimationQueueDrain(callback: () => void): void {
  if (pendingPhaseAdvance) return;
  pendingPhaseAdvance = true;
  const endPause = beginTiming('pause');

  let unsubscribeComplete: (() => void) | null = null;
  let unsubscribeReset: (() => void) | null = null;
  const releaseWait = () => {
    endPause?.();
    pendingPhaseAdvance = false;
    unsubscribeComplete?.();
    unsubscribeReset?.();
  };

  unsubscribeReset = useAnimationQueue.getState().onReset(releaseWait);
  unsubscribeComplete = useAnimationQueue.getState().onComplete(() => {
    if (hasPhaseHoldingAnimation(useAnimationQueue.getState())) return;

    releaseWait();
    callback();
  });
}
