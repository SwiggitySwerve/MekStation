/** One host announces the ending from its saved row or, for a store
 * without durable outcomes, from the completed engine session. */

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  offerCombatOutcome,
  publishCombatOutcome,
  type CombatOutcomeAnswer,
  type CombatOutcomeListener,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { logger } from '@/utils/logger';

export class ServerMatchHostOutcomePublisher {
  private delivery: 'unclaimed' | 'durable' | 'notified' = 'unclaimed';
  /** Who took the saved result while another listener failed. */
  private readonly takenBy = new Set<CombatOutcomeListener>();

  /**
   * Hold the session so the publisher can re-check the engine's own
   * `outcomePublished` guard and lift the outcome on game-over.
   */
  constructor(private readonly session: InteractiveSession) {}

  /** A committed outbox row owns every later attempt, including after a
   * restart. A close cannot announce it independently of its receipt. */
  useDurableOutcome(): void {
    if (this.delivery === 'unclaimed') this.delivery = 'durable';
  }

  /** A listener may accept the result just before writing the notification
   * time fails. In this host, repeat only the write. On restart the campaign
   * still uses the saved battle identity to recognize a repeated result.
   * After `failed` the next call reaches only who has not taken it. */
  notifyFromStore(event: ICombatOutcomeReadyEvent): CombatOutcomeAnswer {
    if (this.delivery === 'notified') return 'taken';
    const answer = offerCombatOutcome(event, this.takenBy);
    if (answer === 'taken') this.delivery = 'notified';
    return answer;
  }

  /**
   * Publish the outcome if neither this host nor the engine
   * (`hasPublishedOutcome`) has, and the game is over. Listener errors don't
   * propagate (the bus swallows them).
   */
  tryPublish(): void {
    if (this.delivery !== 'unclaimed' || this.session.isCommandStaged()) return;
    if (this.session.hasPublishedOutcome()) {
      // Engine already fired; mirror the guard so we don't try again.
      this.delivery = 'notified';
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
      this.delivery = 'notified';
      return;
    }
    // Defensive belt: the engine guard didn't trip (shouldn't happen)
    // — publish ourselves. Mark our guard before emitting so a
    // re-entrant subscriber can't loop.
    this.delivery = 'notified';
    const event: ICombatOutcomeReadyEvent = {
      matchId: outcome.matchId,
      outcome,
    };
    publishCombatOutcome(event);
  }
}
