/**
 * Battle viewport boundary.
 *
 * A mounted battle surface claims the immersive viewport through
 * `useBattleViewport()`. `Layout` owns the claim count and, while any claim
 * is held, hides application navigation (top bar, its mobile menu and the
 * mobile bottom dock) and drops the space reserved for them. Without a
 * `Layout` provider the hook does nothing, so standalone rendering is safe.
 * `useBattleViewport(false)` keeps the navigation. The install prompt stays off
 * every mounted battle, because it would cover the orders.
 */
import { createContext, useContext, useEffect } from 'react';

export interface IBattleViewportController {
  /** Claims the page for a battle; the returned release is idempotent. */
  readonly acquire: (immersive: boolean) => () => void;
}

export const BattleViewportContext =
  createContext<IBattleViewportController | null>(null);

/** Tells `Layout` that a battle is on the page for as long as the caller is mounted. */
export function useBattleViewport(immersive = true): void {
  const controller = useContext(BattleViewportContext);

  useEffect(() => controller?.acquire(immersive), [controller, immersive]);
}
