/**
 * HostGmReviewSurface — the host-facing GM review surface.
 *
 * In `host-review` GM arbitration mode every guest proposal that passes
 * mechanical validation is surfaced to the host, who explicitly issues
 * `approve` or `veto`. This surface lists the pending proposals with the
 * campaign context the host needs to decide:
 *
 *   - what approving takes, and the C-bill balance it was proposed on,
 *   - the relevant faction standing (for an `AcceptContract`),
 *   - the proposal's roster/ledger effect summary.
 *
 * The surface is presentational — the pending queue is owned by the
 * `CampaignGmArbiter`. `approve` / `veto` clicks are forwarded to the
 * caller-supplied `onDecide` callback, which wires them to
 * `CampaignGmArbiter.decide`. The surface introduces no transport.
 */

import React, { useEffect, useRef, useState } from 'react';

import type { IGmLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { GmDecision } from '@/types/campaign/CoopCampaign';
import type { ICommandAuthorityProjection } from '@/types/command-screen';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { LifecycleStateBanner } from '@/components/common/LifecycleStateBanner';

import { GM_BLOCKED_REASON_ID, HostProposalRow } from './HostProposalRow';
import { LifecycleRecoveryNotice } from './LifecycleRecoveryNotice';
import { guestName } from './useCoopParticipants';

// =============================================================================
// Props
// =============================================================================

export interface HostGmReviewSurfaceProps {
  /** The pending guest proposals (from `CampaignGmArbiter.getPendingProposals`). */
  readonly pending: readonly IPendingProposal[];
  /**
   * Called when the host decides a proposal. The caller wires this to
   * `CampaignGmArbiter.decide(proposalId, decision)`.
   */
  readonly onDecide: (proposalId: string, decision: GmDecision) => void;
  /** Without the right to private details, `children` stays out. */
  readonly authorityProjection?: ICommandAuthorityProjection;
  /** Names of the session's players, by player id. */
  readonly playerNames?: ReadonlyMap<string, string>;
  /**
   * The host's lifecycle posture. Omitted on surfaces with no campaign
   * session behind them, so their controls, which are always safe, are
   * not gated.
   */
  readonly lifecycle?: IGmLifecyclePosture;
  /**
   * Clears the standing refusal so the host can retry. The local block
   * is a hint carried forward from the last refusal, not a live
   * subscription - the server is still the authority and re-refuses if
   * the condition holds.
   */
  readonly onClearLifecycleRefusal?: () => void;
  /** More for the host only, under the proposals. */
  readonly children?: React.ReactNode;
}

// =============================================================================
// Helpers
// =============================================================================

/** Whether the reason is rendered: with a recovery, or for a withheld control. */
function blockedReasonShown(
  lifecycle: IGmLifecyclePosture,
  pendingCount: number,
): boolean {
  return (
    lifecycle.recovery !== null ||
    (!lifecycle.commandsEnabled && pendingCount > 0)
  );
}

// =============================================================================
// Component
// =============================================================================

/**
 * The host's GM review surface — a list of pending guest proposals,
 * each with campaign context and an approve / veto control pair.
 *
 * In `auto-approve` mode the pending queue is always empty, so the
 * surface renders an explicit empty state.
 */
export function HostGmReviewSurface({
  pending,
  onDecide,
  authorityProjection,
  playerNames,
  lifecycle,
  onClearLifecycleRefusal = () => {},
  children,
}: HostGmReviewSurfaceProps): React.ReactElement {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const recoveryRef = useRef<HTMLButtonElement>(null);
  // Which approve control the host was standing on. Only approve sets it:
  // the rescue below is for the case where a refusal disables the very
  // button under the cursor, and nothing else.
  const focusedApproveRef = useRef<string | null>(null);
  // What the host last DID, for the live region. Deliberately phrased as
  // "sent": this surface hands the decision to a callback and never sees
  // an acknowledgement, so announcing "vetoed" would assert a server
  // outcome it holds no evidence for. The row leaving the queue is that
  // evidence, and it arrives on its own.
  const [decisionAnnouncement, setDecisionAnnouncement] = useState('');

  /** Records the decision, then forwards it. */
  const decide = (entry: IPendingProposal, decision: GmDecision): void => {
    setDecisionAnnouncement(
      `${decision === 'veto' ? 'Veto' : 'Approval'} sent for ${entry.effectSummary}.`,
    );
    onDecide(entry.proposal.proposalId, decision);
  };

  // Proposers the session has no name for, to tell them apart.
  const unnamed = Array.from(
    new Set(pending.map((entry) => entry.proposal.proposingPlayerId)),
  ).filter((playerId) => !playerNames?.has(playerId));

  // Any standing refusal, not progression alone: a rebuild disables the
  // approve button the host is standing on just as a convergence refusal
  // does, so the focus rescue below has to run for both.
  const refusalStanding =
    lifecycle !== undefined && lifecycle.recovery !== null;
  useEffect(() => {
    // A disabled element cannot hold focus, so when a refusal lands on
    // the button the host had focused the browser drops focus to <body> -
    // a keyboard user is silently returned to the top of the document
    // with no announcement. Move them to the recovery action, which is
    // the thing they can actually do next.
    //
    // Deliberately NOT a general "focus the newest thing" rule: a host
    // who was working elsewhere keeps their place, because stealing focus
    // on an async frame is its own defect.
    if (!refusalStanding) return;
    if (focusedApproveRef.current === null) return;
    // A rebuild renders no recovery BUTTON, so there is nothing to move
    // to. The surface itself is the fallback - it is programmatically
    // focusable for exactly this - and landing there beats landing on
    // <body> at the top of the document.
    if (recoveryRef.current) {
      recoveryRef.current.focus();
    } else {
      surfaceRef.current?.focus();
    }
    focusedApproveRef.current = null;
  }, [refusalStanding]);

  // Only then is it sure that proposals arrive here and can be answered.
  const live = lifecycle === undefined || lifecycle.state === 'live';
  const idle = pending.length === 0;
  const signedOut = lifecycle?.connectionGap === 'signed-out';

  return (
    <div
      ref={surfaceRef}
      data-testid="host-gm-review-surface"
      // Programmatically focusable so focus has somewhere to land when the
      // control it came from no longer exists. Never in the tab order.
      tabIndex={-1}
    >
      <CampaignPanel
        title="Guest Proposals"
        level={3}
        // Nothing is seen below the title then, unless `children` bring a line.
        className={idle && live ? '[&>div:last-child]:mt-0' : undefined}
        actions={
          // What waits is unknown to a window that is not signed in.
          idle &&
          !signedOut && (
            <p
              data-testid="host-gm-review-empty"
              className="text-text-theme-secondary text-sm"
            >
              {live ? 'None waiting.' : 'None in this window.'}
            </p>
          )
        }
      >
        {/*
        What the host just did. Separate from the posture
        strip above: the posture says whether the server will take a
        decision, this says one was sent. Empty - and therefore silent -
        until the host actually decides something, so a cancelled veto
        announces nothing.
      */}
        <p
          data-testid="gm-decision-announcement"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {decisionAnnouncement}
        </p>

        {/* Whether the server will take a decision. Trouble is shown in its
          box; the good state is only read out, because Players shows that
          this window is connected. A missing sign-in is one line: Shared
          Access warns of it above and has the button. */}
        {lifecycle && (
          // The proposals below show that they wait; the words are read out.
          <div className={lifecycle.state === 'pending' ? 'sr-only' : ''}>
            <LifecycleStateBanner
              testId="gm-lifecycle-state"
              state={lifecycle.state}
              message={lifecycle.message}
              quietWhenLive
              plain={signedOut}
              titled={signedOut}
              className={signedOut ? '' : 'mt-3'}
            />
          </div>
        )}

        {/*
        WHY a control is withheld, as a real element with a real id, so
        `aria-describedby` on the disabled button has something to point
        at. Read out only: the strip above shows the same words. Rendered
        only while something is actually refused.
      */}
        {lifecycle && blockedReasonShown(lifecycle, pending.length) && (
          <p
            id={GM_BLOCKED_REASON_ID}
            data-testid="gm-command-blocked-reason"
            className="sr-only"
          >
            {lifecycle.message}
          </p>
        )}

        {lifecycle?.recovery && (
          <LifecycleRecoveryNotice
            recovery={lifecycle.recovery}
            side="gm"
            buttonRef={recoveryRef}
            onClear={onClearLifecycleRefusal}
          />
        )}

        {pending.length > 0 && (
          <ul className="mt-3 space-y-3">
            {/* The gate is decided PER PROPOSAL, not per surface: the
              refusal covers progression only, so it is asked against
              this proposal's intent rather than blanket-disabling the
              queue. */}
            {pending.map((entry) => {
              const { proposalId, proposingPlayerId } = entry.proposal;
              return (
                <HostProposalRow
                  key={proposalId}
                  entry={entry}
                  proposer={
                    playerNames?.get(proposingPlayerId) ??
                    guestName(proposingPlayerId, unnamed)
                  }
                  lifecycle={lifecycle}
                  onDecide={(decision) => decide(entry, decision)}
                  // Any other control taking focus clears the rescue target.
                  onDecisionFocus={(decision) => {
                    focusedApproveRef.current =
                      decision === 'approve' ? proposalId : null;
                  }}
                  surfaceRef={surfaceRef}
                />
              );
            })}
          </ul>
        )}

        {authorityProjection?.canViewPrivateGmMetadata !== false && children}
      </CampaignPanel>
    </div>
  );
}
