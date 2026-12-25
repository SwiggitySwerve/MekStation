import React, { useMemo } from 'react';

import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
/**
 * CampaignCoopRouteSurface — page-level coordinator for the Wave 6.1
 * conditional-render contract (`wire-coop-campaign-route`, Section 2).
 *
 * Every campaign page in the detail tree mounts this surface near the top
 * of its content tree. The component decides whether to render the host
 * review surface, the guest proposal overlay, or NOTHING based on the
 * campaign's `coopSession` field:
 *
 *   - `coopSession === undefined` — single-player. The component renders
 *     nothing; every existing mutation control on the page behaves as it
 *     did before this change. This preserves the single-player path
 *     untouched (spec scenario "Single-player campaign mounts neither
 *     co-op surface").
 *   - `coopSession.mode === 'host'` (and `dashboardMount` is `true`, and
 *     `useHostsCoopSession` says this browser hosts it) — mount the `<HostGmReviewSurface>` with the current pending-proposal
 *     queue (spec scenario "Host-review surface mounts on the campaign
 *     dashboard"). Non-dashboard sub-routes pass `dashboardMount={false}`
 *     so the surface only appears once per session.
 *   - `coopSession.mode === 'guest'` — mount the `<GuestProposalSurface>`
 *     with the actions appropriate for the current route. Each action
 *     submits an `IGuestProposal` via `useGuestProposals.submit` instead
 *     of mutating campaign state directly (spec scenario "Guest joins a
 *     co-op campaign via room code", final AND clause).
 *
 * The component is presentational — the pending queue (host side) and
 * the proposal transport (guest side) are owned by the caller. For
 * Wave 6.1, the queue is a stub (empty) and the transport resolves
 * unavailable; the live CO1 broadcast wiring replaces the transport prop.
 * The seam is deliberate so the live wiring is a single replacement of
 * the transport prop, not a re-architecture.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';
import type {
  GmDecision,
  GuestProposalResult,
} from '@/types/campaign/CoopCampaign';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import {
  campaignRefusalFromServerErrorCode,
  deriveGmLifecyclePosture,
  toCampaignLifecyclePosture,
  type GmConnectionGap,
} from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { COOP_GUEST_MARKET_REFUSAL } from '@/lib/campaign/markets/offerLifecycle';
import { campaignSyncPostureFromMirrorStatus } from '@/lib/campaign/replica/campaignSyncUxState';
import { buildCoopCampaignAuthorityProjection } from '@/lib/command-screen';
import { INVALID_CAMPAIGN_INTENT } from '@/types/campaign/CampaignSync';
import { wholeCBills } from '@/types/campaign/Money';

import { CampaignSyncStateBanner } from './CampaignSyncStateBanner';
import { GmScopeAuditList } from './GmScopeAuditList';
import {
  GuestProposalSurface,
  type IGuestActionDescriptor,
} from './GuestProposalSurface';
import { HostGmReviewSurface } from './HostGmReviewSurface';
import { unitCountText } from './unitCountText';
import { useGuestProposals } from './useGuestProposals';

// =============================================================================
// Route → guest actions
// =============================================================================

/**
 * The campaign-detail sub-routes that surface guest proposal controls.
 * Mirrors the 5 mutation-surface sub-routes called out by task 2.2
 * (`personnel`, `mech-bay`, `hiring`, `contract-market`, `finances`),
 * plus the dashboard which is host-side-only, and the starmap, repair bay,
 * unit market, forces, missions and GM ledger, where the host's changes need its
 * connection, a guest follows them, and guests have no proposal.
 */
export type CampaignCoopRouteId =
  | 'dashboard'
  | 'personnel'
  | 'mech-bay'
  | 'hiring'
  | 'contract-market'
  | 'finances'
  | 'starmap'
  | 'repair-bay'
  | 'unit-market'
  | 'forces'
  | 'missions'
  | 'gm-ledger';

/**
 * Build the proposal actions for a given campaign sub-route. Each action
 * raises an `ICampaignIntent` of the kind the route's mutation controls
 * would have invoked on a single-player campaign. The intent payload is
 * route-appropriate but minimal — the GM review surface is what decides
 * whether the proposal is reasonable; the guest controls do not enforce
 * any campaign-side constraints (spec "every campaign-mutating control
 * on the page tree SHALL submit IGuestProposal").
 *
 * Wave 6.1 ships the canonical action set per route. Subsequent waves
 * may add per-pilot / per-mech granularity by extending this map.
 */
function buildActionsForRoute(
  routeId: CampaignCoopRouteId,
  campaignId: string,
): readonly IGuestActionDescriptor[] {
  const baseIntent = <K extends ICampaignIntent['kind']>(
    kind: K,
    payload: Extract<ICampaignIntent, { kind: K }>['payload'],
  ): ICampaignIntent =>
    ({
      campaignId,
      intentId: `intent-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      payload,
    }) as ICampaignIntent;

  switch (routeId) {
    // K14b: a hire or an acceptance must name an offer from the host's
    // market, and guests do not receive it - so there is no real offer to
    // propose. These used to raise an invented recruit at 12,000 C-bills
    // and an invented contract. Shown disabled, with the reason.
    case 'personnel':
    case 'hiring':
      return [
        {
          kind: 'HireOffer',
          label: 'Propose: Hire Pilot',
          disabledReason: COOP_GUEST_MARKET_REFUSAL,
        },
      ];
    case 'contract-market':
      return [
        {
          kind: 'AcceptContract',
          label: 'Propose: Accept Contract',
          disabledReason: COOP_GUEST_MARKET_REFUSAL,
        },
      ];
    case 'finances':
      return [
        {
          kind: 'SpendFunds',
          label: 'Propose: Spend Funds',
          buildIntent: () =>
            baseIntent('SpendFunds', {
              amount: 50000,
              reason: 'Co-op proposal — operational expenditure',
            }),
        },
      ];
    case 'mech-bay':
      return [
        {
          kind: 'AllocateSalvage',
          label: 'Propose: Allocate Salvage',
          buildIntent: () =>
            baseIntent('AllocateSalvage', {
              value: 100000,
            }),
        },
      ];
    case 'dashboard':
      // Dashboard is host-side-only; guests never see action buttons here.
      return [];
    case 'starmap':
      // Only the host moves the company; there is no travel proposal.
      return [];
    case 'repair-bay':
      // There is no proposal for changing the repair order.
      return [];
    case 'unit-market':
      // Only the host trades; there is no purchase or sale proposal.
      return [];
    case 'forces':
    case 'missions':
    case 'gm-ledger':
      // A guest only follows the host here.
      return [];
    default: {
      const exhaustive: never = routeId;
      void exhaustive;
      return [];
    }
  }
}

// =============================================================================
// Props
// =============================================================================

export interface CampaignCoopRouteSurfaceProps {
  readonly compactAvailability?: boolean;
  /** The current campaign — drives the co-op gate. */
  readonly campaign: ICampaign | null;
  /** Identifier of the current sub-route. */
  readonly routeId: CampaignCoopRouteId;
  /**
   * True on the dashboard sub-route only — the surface mounts
   * `<HostGmReviewSurface>` for hosts here and nowhere else. Non-dashboard
   * routes pass `false`.
   */
  readonly dashboardMount?: boolean;
  /**
   * Host-side: the pending guest proposals to surface. Default empty —
   * Wave 6.1 ships the surface mount; live CO1-feed wiring lands in
   * Wave 6.2 by replacing this prop with the live arbiter state.
   */
  readonly pendingProposals?: readonly IPendingProposal[];
  /**
   * Host-side: invoked when the host clicks approve / veto. Default is a
   * no-op; Wave 6.2 replaces with a wire-through to `CampaignGmArbiter.decide`.
   */
  readonly onDecide?: (proposalId: string, decision: GmDecision) => void;
  /** Host-side: names of the session's players, by player id. */
  readonly playerNames?: ReadonlyMap<string, string>;
  /**
   * Guest-side: the submit transport. Default resolves as unavailable
   * so the UI never leaves a guest action pending forever while the
   * live CO1 proposal transport is still being wired.
   */
  readonly proposalTransport?: (
    proposal: import('@/types/campaign/CoopCampaign').IGuestProposal,
  ) => Promise<GuestProposalResult>;
  /**
   * Guest-side: the proposing player's id. Stamped on every raised
   * proposal. Defaults to a stable placeholder for the Wave 6.1 wiring;
   * Wave 6.2 replaces with the authenticated multiplayer player id.
   */
  readonly proposingPlayerId?: string;
  /**
   * Host-side: the campaign event stream this GM has received, rendered
   * with per-event scope for audit (task 3.6). Omitted on guest
   * surfaces - a guest is never handed the full stream.
   */
  readonly auditEvents?: readonly ICampaignEvent[];
  /** Host-side: why this window does not hear the server; absent when it does. */
  readonly connectionGap?: GmConnectionGap;
  /**
   * The error code of the last refusal the campaign server sent this
   * host, verbatim off the wire. Mapped to a posture by the single door
   * in `campaignLifecycleState` - the surface never invents one.
   */
  readonly lastRefusalCode?: string | null;
  /**
   * The recovery action the server named beside that code, verbatim off
   * the wire. Rendered as the server's instruction; never invented here.
   */
  readonly lastRefusalAction?: string | null;
  /**
   * Clears that refusal so the host can retry. The block is a hint from
   * the last refusal, not a live subscription; the server is still the
   * authority and re-refuses if the condition holds.
   */
  readonly onClearRefusal?: () => void;
  readonly guestMirrorSummary?: {
    readonly status:
      | 'connecting'
      | 'synced'
      | 'missing-token'
      | 'reconnecting'
      | 'paused'
      | 'access-ended';
    readonly balance?: number;
    readonly salvagePool?: number;
    readonly rosterUnitCount?: number;
    /** How many of `rosterUnitCount` are destroyed. */
    readonly destroyedUnitCount?: number;
    readonly pilotCount?: number;
    readonly lastSequence?: number;
  };
}

// =============================================================================
// Component
// =============================================================================

/**
 * Default no-op transport — resolves immediately as a mechanical
 * rejection so a guest proposal does not appear to be waiting on a GM
 * decision when no live transport exists. Live transport replaces this
 * prop.
 */
const defaultUnavailableTransport = async (
  proposal: import('@/types/campaign/CoopCampaign').IGuestProposal,
): Promise<GuestProposalResult> => ({
  status: 'mechanically-rejected',
  proposalId: proposal.proposalId,
  code: INVALID_CAMPAIGN_INTENT,
  reason: 'session-closed',
});

export function CampaignCoopRouteSurface(
  props: CampaignCoopRouteSurfaceProps,
): React.ReactElement | null {
  const {
    campaign,
    routeId,
    dashboardMount = false,
    pendingProposals = [],
    onDecide = () => {
      /* Wave 6.2 wires to CampaignGmArbiter.decide */
    },
    proposalTransport = defaultUnavailableTransport,
    playerNames,
    proposingPlayerId = 'co-op-guest',
    auditEvents = [],
    connectionGap,
    lastRefusalCode = null,
    lastRefusalAction = null,
    onClearRefusal = () => {},
    guestMirrorSummary,
  } = props;

  // Always call hooks unconditionally — the early-return below is a render
  // gate, not a hook gate.
  const guestActions = useMemo(
    () => buildActionsForRoute(routeId, campaign?.id ?? 'unknown-campaign'),
    [routeId, campaign?.id],
  );
  const hostsSession = useHostsCoopSession(campaign?.coopSession);
  const proposalsApi = useGuestProposals(proposalTransport, proposingPlayerId);
  const authorityProjection = useMemo(
    () =>
      buildCoopCampaignAuthorityProjection({
        mode:
          campaign?.coopSession?.mode === 'host'
            ? 'host'
            : campaign?.coopSession?.mode === 'guest'
              ? 'guest'
              : 'single-player',
        routeId,
        pendingProposalCount: pendingProposals.length,
      }),
    [campaign?.coopSession?.mode, pendingProposals.length, routeId],
  );
  // The host's posture. `lastRefusalCode` is a raw wire code, so it goes
  // through the mapper rather than being trusted as a posture.
  const gmLifecycle = useMemo(
    () =>
      deriveGmLifecyclePosture({
        connectionGap,
        refusal:
          lastRefusalCode === null
            ? null
            : campaignRefusalFromServerErrorCode(
                lastRefusalCode,
                lastRefusalAction,
              ),
        pendingProposalCount: pendingProposals.length,
      }),
    [
      connectionGap,
      lastRefusalAction,
      lastRefusalCode,
      pendingProposals.length,
    ],
  );
  // The guest's posture.
  //
  // `refusal` used to be hardcoded null here, on the reasoning that
  // progression was the only thing the server refused and no guest route
  // raises an `AdvanceDay`. That stopped being true: the command
  // admission gate refuses `PROJECTION_REBUILDING` and the staleness
  // family BEFORE the intent is read, so they apply to every command a
  // guest can raise. The refusal now comes through the same mapper door
  // the host uses - the surface never invents a posture the server did
  // not send.
  const guestLifecycle = useMemo(() => {
    if (!guestMirrorSummary) return undefined;
    const resolved = proposalsApi.proposals.filter(
      (tracked) => tracked.status !== 'pending',
    );
    return toCampaignLifecyclePosture(
      campaignSyncPostureFromMirrorStatus(guestMirrorSummary.status),
      {
        proposalAwaitingGm: proposalsApi.proposals.some(
          (tracked) => tracked.status === 'pending',
        ),
        lastProposalCommitted:
          resolved[resolved.length - 1]?.status === 'committed',
        refusal:
          lastRefusalCode === null
            ? null
            : campaignRefusalFromServerErrorCode(
                lastRefusalCode,
                lastRefusalAction,
              ),
      },
    );
  }, [
    guestMirrorSummary,
    lastRefusalAction,
    lastRefusalCode,
    proposalsApi.proposals,
  ]);

  // Single-player campaigns mount neither co-op surface.
  if (!campaign?.coopSession) {
    return null;
  }

  const availability = (
    <div className={props.compactAvailability ? 'hidden sm:block' : undefined}>
      <ModeAvailabilityNotice mode="coop" compact={props.compactAvailability} />
    </div>
  );

  if (campaign.coopSession.mode === 'host') {
    // Host-review surface mounts ONLY on the dashboard so the host sees
    // the pending queue at a glance — sub-routes stay clean (task 2.1).
    if (!dashboardMount || !hostsSession) {
      return null;
    }
    return (
      <div data-testid="campaign-coop-route-surface-host" className="mb-6">
        {availability}
        <HostGmReviewSurface
          pending={pendingProposals}
          onDecide={onDecide}
          playerNames={playerNames}
          authorityProjection={authorityProjection}
          lifecycle={gmLifecycle}
          onClearLifecycleRefusal={onClearRefusal}
        />
        {/*
          Per-event scope audit (task 3.6). The GM sees the full stream
          WITH the scope each event was stamped with at emission, so a
          misclassification - which every downstream filter would then
          faithfully obey - is discoverable by a human.
        */}
        <GmScopeAuditList events={auditEvents} />
      </div>
    );
  }

  // Guest mode — present the proposal-controls overlay scoped to this route.
  if (campaign.coopSession.mode === 'guest') {
    // Guest mode is render-only on the dashboard — proposals get raised
    // from the mutation sub-routes, not the dashboard summary.
    if (dashboardMount) {
      // What a guest can see and do here no longer holds then.
      const accessEnded = guestMirrorSummary?.status === 'access-ended';
      return (
        <div
          data-testid="campaign-coop-route-surface-guest-dashboard-banner"
          className="mb-6 rounded-lg border border-sky-700 bg-sky-900/30 p-4 text-sm text-sky-200"
        >
          {availability}
          {!accessEnded && (
            <p>
              You are joined as a guest. Mutation controls on every sub-route
              submit proposals to the host for review instead of mutating
              campaign state directly.
            </p>
          )}
          {guestLifecycle && (
            <div className="mt-3">
              <CampaignSyncStateBanner posture={guestLifecycle} />
            </div>
          )}
          {/*
            Scoped-perspective label (task 3.6). A guest view legitimately
            omits events outside its grant, and a view that omits silently
            is indistinguishable from a quiet campaign - so the partial
            nature is stated outright. It deliberately reports NO count or
            marker of what was withheld: that would rebuild exactly the
            inference channel the scoped projection and snapshot proofs
            exist to close.
          */}
          {!accessEnded && (
            <p
              data-testid="guest-scoped-perspective-label"
              className="mt-3 text-xs text-sky-300/80"
            >
              Scoped view: you see the campaign activity shared with you. Other
              activity in this campaign is not part of your view.
            </p>
          )}
          {guestMirrorSummary && !accessEnded ? (
            <dl
              className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-5"
              data-testid="guest-mirror-sync-summary"
            >
              <div>
                <dt className="text-sky-300/80">Sync</dt>
                <dd data-testid="guest-mirror-sync-status">
                  {guestMirrorSummary.status}
                </dd>
              </div>
              <div>
                <dt className="text-sky-300/80">Balance</dt>
                <dd data-testid="guest-mirror-balance">
                  {guestMirrorSummary.balance === undefined ||
                  guestMirrorSummary.balance === null
                    ? 'pending'
                    : wholeCBills(guestMirrorSummary.balance)}
                </dd>
              </div>
              <div>
                <dt className="text-sky-300/80">Salvage</dt>
                <dd data-testid="guest-mirror-salvage">
                  {guestMirrorSummary.salvagePool === undefined
                    ? 'pending'
                    : wholeCBills(guestMirrorSummary.salvagePool)}
                </dd>
              </div>
              <div>
                <dt className="text-sky-300/80">Units</dt>
                <dd data-testid="guest-mirror-unit-count">
                  {unitCountText(
                    guestMirrorSummary.rosterUnitCount ?? 0,
                    guestMirrorSummary.destroyedUnitCount ?? 0,
                    true,
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sky-300/80">Seq</dt>
                <dd data-testid="guest-mirror-last-sequence">
                  {guestMirrorSummary.lastSequence ?? -1}
                </dd>
              </div>
            </dl>
          ) : null}
        </div>
      );
    }
    return (
      <div data-testid="campaign-coop-route-surface-guest" className="mb-6">
        {availability}
        <GuestProposalSurface
          api={proposalsApi}
          actions={guestActions}
          authorityProjection={authorityProjection}
          syncPosture={guestLifecycle}
          onClearLifecycleRefusal={onClearRefusal}
        />
      </div>
    );
  }

  // Exhaustive narrowing guard.
  const exhaustive: never = campaign.coopSession.mode;
  void exhaustive;
  return null;
}
