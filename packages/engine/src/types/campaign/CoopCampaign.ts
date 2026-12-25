/**
 * Co-op campaign play: a guest campaign action is an `IGuestProposal` the
 * host arbitrates as Game Master to a `GmDecision`.
 *
 *   - `CoopParticipationChoice` — per-mission `deploy` vs `command-hq`.
 *   - `GmArbitrationMode` — `auto-approve` vs `host-review`.
 *   - `IGuestProposal` — a guest campaign action awaiting GM arbitration,
 *     wrapping an `ICampaignIntent`.
 *   - `GmDecision` — the GM's `approve` / `veto` resolution.
 *
 * Plus the typed `veto` rejection (`PROPOSAL_VETOED`) — distinct from
 * the mechanical `INVALID_CAMPAIGN_INTENT` so the guest UI can tell
 * "the GM chose no" apart from "this was impossible".
 *
 * Every shape is JSON-safe so a proposal / decision survives the
 * WebSocket transport and the persisted log round-trip.
 */

import type { ICampaignIntent } from './CampaignSync';

// =============================================================================
// Per-mission participation choice
// =============================================================================

/**
 * A per-mission, per-player participation choice.
 *
 *   - `deploy`     — the player's force enters the encounter and the
 *     player commands it on the tactical map through `ServerMatchHost`.
 *   - `command-hq` — the player does not take the map. Their force sits
 *     the mission out (or is fielded per the configured default) and the
 *     player retains access to the campaign-management surfaces while
 *     the battle runs.
 *
 * At least one player MUST choose `deploy` — a launch with both players
 * in HQ has no one to fight it and is blocked at launch.
 */
export type CoopParticipationChoice = 'deploy' | 'command-hq';

// =============================================================================
// GM arbitration mode
// =============================================================================

/**
 * How the GM arbitrates guest proposals for this campaign.
 *
 *   - `auto-approve` — a guest proposal that passes mechanical
 *     validation is committed immediately, with no host interaction. The
 *     low-friction default for trusting co-op partners.
 *   - `host-review` — every guest proposal that passes mechanical
 *     validation is surfaced to the host, who explicitly issues
 *     `approve` or `veto`.
 *
 * In both modes mechanical validation is the floor — the GM can
 * never approve a proposal that violates the ledger invariant.
 */
export type GmArbitrationMode = 'auto-approve' | 'host-review';

// =============================================================================
// Guest proposal
// =============================================================================

/**
 * A guest campaign action awaiting GM arbitration.
 *
 * It carries the underlying `intent` plus proposal metadata so the host's
 * review surface and the guest's pending indicator can correlate it.
 *
 * Only an `approve` `GmDecision` proceeds to commit-and-broadcast.
 */
export interface IGuestProposal {
  /** Client-generated id, for correlation across proposal/decision. */
  readonly proposalId: string;
  /** Campaign id this proposal targets. */
  readonly campaignId: string;
  /** The guest player id that raised the proposal. */
  readonly proposingPlayerId: string;
  /** Guest wall-clock ISO 8601 timestamp the proposal was raised. */
  readonly ts: string;
  /** The campaign intent the GM arbitrates. */
  readonly intent: ICampaignIntent;
}

// =============================================================================
// GM decision
// =============================================================================

/**
 * The GM's resolution of a guest proposal:
 *
 *   - `approve` — the proposal's intent proceeds to commit-and-
 *     broadcast through the `CampaignMatchHost`.
 *   - `veto`    — the proposal is resolved without committing anything;
 *     the guest receives a typed `PROPOSAL_VETOED` rejection.
 */
export type GmDecision = 'approve' | 'veto';

// =============================================================================
// Veto rejection
// =============================================================================

/**
 * The error code returned when the GM resolves a guest proposal with a
 * `veto`. It is deliberately DISTINCT from the mechanical
 * `INVALID_CAMPAIGN_INTENT` so the guest UI can present "the GM chose
 * no" differently from "this action was impossible".
 */
export const PROPOSAL_VETOED = 'PROPOSAL_VETOED' as const;

/**
 * A typed rejection envelope for a vetoed guest proposal — the co-op
 * analogue of `ICampaignIntentError`. Carries the originating
 * `proposalId` so the guest UI can clear the right pending indicator.
 *
 * A veto commits no campaign event and leaves the connection open — the
 * guest may submit a different proposal.
 */
export interface IProposalVetoError {
  readonly ok: false;
  readonly code: typeof PROPOSAL_VETOED;
  /** The proposal the GM vetoed. */
  readonly proposalId: string;
  /**
   * Distinguishes a host-driven veto
   * from an auto-veto triggered by the host-review timeout. The guest UI
   * reads this to label the rejection badge — host-veto is "the GM said
   * no" (a directed decision), `host-review-timeout` is "the GM didn't
   * respond" (the proposal aged out). Omitted on legacy / host-driven
   * vetoes for backward compat.
   */
  readonly reason?: 'host-review-timeout';
}

// =============================================================================
// Proposal resolution
// =============================================================================

/**
 * The ways a guest proposal resolves, surfaced back to the guest so
 * its pending indicator clears with the right outcome:
 *
 *   - `committed`            — the GM approved; the intent committed.
 *   - `vetoed`               — the GM vetoed; nothing committed.
 *   - `mechanically-rejected`— mechanical validation failed before any review;
 *     nothing committed.
 *   - `pending`              — `host-review` mode, awaiting the host.
 *   - `stale-head`           — the proposal was fine and the campaign
 *     moved under it; resync and propose again.
 */
export type ProposalResolutionStatus =
  | 'committed'
  | 'vetoed'
  | 'mechanically-rejected'
  | 'pending'
  | 'stale-head';

/**
 * The result of submitting a guest proposal to the `CampaignMatchHost`.
 * A discriminated union over `status`.
 *
 *   - `committed` carries the broadcast events.
 *   - `vetoed` carries the typed `PROPOSAL_VETOED` error.
 *   - `mechanically-rejected` carries the `INVALID_CAMPAIGN_INTENT`
 *     reason.
 *   - `pending` carries nothing — the host has yet to decide.
 */
export type GuestProposalResult =
  | {
      readonly status: 'committed';
      readonly proposalId: string;
      readonly events: readonly import('./CampaignSync').ICampaignEvent[];
    }
  | {
      readonly status: 'vetoed';
      readonly proposalId: string;
      readonly error: IProposalVetoError;
    }
  | {
      readonly status: 'mechanically-rejected';
      readonly proposalId: string;
      readonly code: typeof import('./CampaignSync').INVALID_CAMPAIGN_INTENT;
      readonly reason: import('./CampaignSync').CampaignIntentRejectionReason;
    }
  | {
      readonly status: 'pending';
      readonly proposalId: string;
    }
  /**
   * The proposal was fine and the head moved under it.
   *
   * Its own status because folding it into `mechanically-rejected` would
   * tell the GM their proposal was invalid when it was not - and would
   * send them to fix a proposal that needs no fixing. The recovery is to
   * resync and re-propose.
   */
  | {
      readonly status: 'stale-head';
      readonly proposalId: string;
      readonly refusal: import('./CampaignSync').ICampaignStaleHeadRefusal;
    };

/**
 * Build the typed veto error for a vetoed proposal.
 */
export function toProposalVetoError(proposalId: string): IProposalVetoError {
  return { ok: false, code: PROPOSAL_VETOED, proposalId };
}
