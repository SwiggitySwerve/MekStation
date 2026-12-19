/**
 * Battle viewport boundary.
 *
 * A mounted battle surface claims the immersive viewport through
 * `useBattleViewport()`. `Layout` owns the claim count and, while any claim
 * is held, hides application navigation (top bar, its mobile menu and the
 * mobile bottom dock) and drops the space reserved for them. Without a
 * `Layout` provider the hook does nothing, so standalone rendering is safe.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { createContext, useContext, useEffect } from 'react';

export interface IBattleViewportController {
  /** Claims the immersive viewport; the returned release is idempotent. */
  readonly acquire: () => () => void;
}

export const BattleViewportContext =
  createContext<IBattleViewportController | null>(null);

/** Requests the immersive battle viewport for as long as the caller is mounted. */
export function useBattleViewport(enabled = true): void {
  const controller = useContext(BattleViewportContext);

  useEffect(
    () => (enabled ? controller?.acquire() : undefined),
    [controller, enabled],
  );
}
