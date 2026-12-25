/**
 * The campaign-facing consequences derived from a resolved co-op
 * encounter. The caller (the post-battle pipeline) derives these from
 * the `ICombatOutcome`; `deriveCoopBattleConsequences` provides a
 * default derivation, but a richer campaign loop may supply its own.
 */

import type { ICampaignRosterUnit } from './CampaignSync';

export interface ICoopBattleConsequences {
  /** Campaign id the resolved co-op encounter belongs to. */
  readonly campaignId: string;
  /** Combat session id — the LINK between the combat log and this. */
  readonly matchId: string;
  /** Durable combat-outbox version; legacy callers default to version 1. */
  readonly outcomeVersion?: number;
  /**
   * Net C-bill change from the battle (mission payout, repair costs).
   * Positive credits the campaign; negative debits it. Zero emits no
   * `FundsChanged` event.
   */
  readonly fundsDelta: number;
  /** Human-readable reason stamped on the `FundsChanged` event. */
  readonly fundsReason: string;
  /**
   * C-bill value of salvage recovered from the battle. Added to the
   * campaign salvage pool; zero emits no `SalvageAllocated` event.
   */
  readonly salvageValue: number;
  /**
   * Roster units whose status changed in the battle (damaged,
   * destroyed). Emitted as `RosterUnitChanged` events so both mirrors
   * converge on the post-battle roster.
   */
  readonly rosterChanges: readonly ICoopRosterChange[];
}

/**
 * One roster-unit change produced by a co-op battle.
 */
export type ICoopRosterChange = Pick<
  ICampaignRosterUnit,
  'unitId' | 'designation' | 'status'
>;
