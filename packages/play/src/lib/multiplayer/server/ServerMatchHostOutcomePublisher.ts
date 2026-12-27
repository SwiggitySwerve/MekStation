/**
 * ServerMatchHostOutcomePublisher — the server-side `CombatOutcomeReady`
 * safety net for one `ServerMatchHost`. The engine publishes first
 * (`InteractiveSession.tryFinalizeAndPublish`); this covers a close that
 * bypasses it, such as `closeMatch` on a server shutdown, once per match.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  publishCombatOutcome,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { logger } from '@/utils/logger';

export class ServerMatchHostOutcomePublisher {
  private hostOutcomePublished = false;

  /**
   * Hold the session so the publisher can re-check the engine's own
   * `outcomePublished` guard and lift the outcome on game-over.
   */
  constructor(private readonly session: InteractiveSession) {}

  /**
   * The journal-authority path publishes from its durable outcome row rather
   * than this constructor-bound session. Mirror that publication here so a
   * later `closeMatch` safety-net call cannot emit a second outcome.
   */
  markPublishedFromDurableOutbox(): void {
    this.hostOutcomePublished = true;
  }

  /**
   * Publish the outcome if neither this host nor the engine
   * (`hasPublishedOutcome`) has, and the game is over. Listener errors don't
   * propagate (the bus swallows them).
   */
  tryPublish(): void {
    if (this.hostOutcomePublished) return;
    if (this.session.hasPublishedOutcome()) {
      // Engine already fired; mirror the guard so we don't try again.
      this.hostOutcomePublished = true;
      return;
    }
    if (!this.session.isGameOver()) return;
    let outcome;
    try {
      outcome = this.session.getOutcome();
    } catch (error) {
      // A failed derivation is logged and nothing is published by this
      // call; it does not crash the host.
      const { matchId, id } = this.session.getSession();
      logger.warn(
        `[ServerMatchHost] no combat outcome published for match ${matchId ?? id}`,
        error,
      );
      return;
    }
    // `getOutcome()` itself routes through `tryFinalizeAndPublish`,
    // which means by the time it returns the engine guard is set and
    // the bus has fired. Re-check the engine guard so we mirror it.
    if (this.session.hasPublishedOutcome()) {
      this.hostOutcomePublished = true;
      return;
    }
    // Defensive belt: the engine guard didn't trip (shouldn't happen)
    // — publish ourselves. Mark our guard before emitting so a
    // re-entrant subscriber can't loop.
    this.hostOutcomePublished = true;
    const event: ICombatOutcomeReadyEvent = {
      matchId: outcome.matchId,
      outcome,
    };
    publishCombatOutcome(event);
  }
}
