/**
 * Combat Outcome Bus
 *
 * A tiny in-process
 * pub/sub channel that bridges `InteractiveSession` (engine, framework
 * agnostic) and `useCampaignStore` (UI / Zustand store, lifecycle bound
 * to the React tree). Keeping the bus here — separate from both layers —
 * lets the engine emit without importing the store, and lets the store
 * subscribe without importing the engine.
 *
 * The bus is intentionally minimal:
 *   - in-memory (no persistence, no cross-tab),
 *   - synchronous delivery (subscribers run during `publish`),
 *   - idempotent at the publish site (callers track per-match dedupe).
 *
 */

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { logger } from '@/utils/logger';

/**
 * Payload published whenever a session resolves to `Completed` and an
 * `ICombatOutcome` is derivable. The `outcome.matchId` is also surfaced
 * at the top level so subscribers don't have to reach into the outcome.
 */
export interface ICombatOutcomeReadyEvent {
  readonly matchId: string;
  readonly outcome: ICombatOutcome;
  /**
   * The campaign the battle was launched for, when the publisher knows it. A
   * subscriber with another one open must throw, so the publisher keeps it.
   */
  readonly campaignId?: string | null;
}

type CombatOutcomeListener = (event: ICombatOutcomeReadyEvent) => void;

const listeners = new Set<CombatOutcomeListener>();

/**
 * Subscribe to `CombatOutcomeReady` events. Returns an unsubscribe
 * function — callers MUST invoke it on teardown so test isolation holds
 * and the campaign store doesn't leak listeners across HMR reloads.
 *
 * Listeners receive every published event; per-match dedupe is the
 * subscriber's responsibility (the campaign store does this via the
 * `processedBattleIds` ledger / queue containment check).
 */
export function subscribeToCombatOutcome(
  listener: CombatOutcomeListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Publish a `CombatOutcomeReady` event to every current subscriber.
 * Synchronous — listeners run before this returns. Listener throws are
 * isolated so a buggy subscriber can't take down the engine.
 */
export function publishCombatOutcome(event: ICombatOutcomeReadyEvent): boolean {
  // Snapshot the listeners before iterating so a subscriber that calls
  // `subscribeToCombatOutcome` / unsubscribe during dispatch can't mutate
  // the iteration set.
  const snapshot = Array.from(listeners);
  let consumed = false;
  for (const listener of snapshot) {
    try {
      listener(event);
      consumed = true;
    } catch (error) {
      logger.error('CombatOutcomeReady subscriber failed', error);
    }
  }
  return consumed;
}

/**
 * Test-only helper: drop every subscriber. Lets test setups guarantee a
 * clean bus without depending on listener teardown order.
 */
export function _resetCombatOutcomeBus(): void {
  listeners.clear();
}
