/**
 * HostGmReviewSurface — the host-facing GM review surface (CO2).
 *
 * In `host-review` GM arbitration mode every guest proposal that passes
 * CO1 mechanical validation is surfaced to the host, who explicitly
 * issues `approve` or `veto` (design D5). This surface lists the
 * pending proposals with the campaign context the host needs to decide:
 *
 *   - the current C-bill balance,
 *   - the relevant faction standing (for an `AcceptContract`),
 *   - the proposal's roster/ledger effect summary.
 *
 * (spec "Host GM Review Surface".)
 *
 * The surface is presentational — the pending queue is owned by the
 * `CampaignGmArbiter`. `approve` / `veto` clicks are forwarded to the
 * caller-supplied `onDecide` callback, which wires them to
 * `CampaignGmArbiter.decide`. The surface introduces no transport
 * (design D7).
 */

import React, { useEffect, useRef, useState } from 'react';

import type { IGmLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { GmDecision } from '@/types/campaign/CoopCampaign';
import type { ICommandAuthorityProjection } from '@/types/command-screen';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { LifecycleStateBanner } from '@/components/common/LifecycleStateBanner';
import { Badge, Button, Notice } from '@/components/ui';
import { COMMAND_PATH_LABELS } from '@/lib/command-screen/commandAuthorityProjection';
import { formatCBills } from '@/types/campaign/Money';

import { guestName } from './useCoopParticipants';
import { VetoConfirmationDialog } from './VetoConfirmationDialog';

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
  /**
   * The secondary controls. Each renders only when its handler is
   * supplied: a Preview, Manual or GM Fix button with nothing behind it
   * would be a control that does nothing when pressed. The dashboard
   * mount supplies none of them, so it shows Approve and Veto only.
   */
  readonly onPreview?: (proposalId: string) => void;
  readonly onManualTakeover?: (proposalId: string) => void;
  readonly onGmCorrection?: (proposalId: string) => void;
  readonly authorityProjection?: ICommandAuthorityProjection;
  /** Names of the session's players, by player id. */
  readonly playerNames?: ReadonlyMap<string, string>;
  /**
   * The host's lifecycle posture (umbrella 19.1/19.2). Omitted on
   * surfaces with no campaign session behind them, which keeps their
   * pre-19.2 behaviour rather than silently gating controls that were
   * always safe.
   */
  readonly lifecycle?: IGmLifecyclePosture;
  /**
   * Clears the standing refusal so the host can retry. The local block
   * is a hint carried forward from the last refusal, not a live
   * subscription - the server is still the authority and re-refuses if
   * the condition holds.
   */
  readonly onClearLifecycleRefusal?: () => void;
  /** Optional class override for the surface container. */
  readonly className?: string;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Whether the server would refuse this exact decision right now.
 *
 * Two refusals with two different reaches, and the gate has to keep them
 * apart or it is lying in one direction or the other:
 *
 *   - `CAMPAIGN_NOT_CONVERGED` is checked AGAINST THE INTENT. The server
 *     refuses `AdvanceDay` - including the host's approval of a guest's
 *     `AdvanceDay` - and takes everything else. So only that one approval
 *     is withheld; disabling the rest would strand the host with a queue
 *     they are entitled to clear.
 *   - a rebuild or a stale branch is decided BEFORE the intent is read:
 *     `executeCampaignCommand` returns `blocked` from its admission arm,
 *     so approving ANY proposal is refused. Gating only progression here
 *     would hand the host a live-looking Approve on a command the server
 *     has already decided against.
 *
 * A veto is never refused either way. It removes a proposal from the
 * arbiter's queue and appends no campaign event, so no admission gate
 * sees it - which is exactly why it must stay live while the projection
 * rebuilds.
 */
function decisionRefused(
  entry: IPendingProposal,
  decision: GmDecision,
  lifecycle: IGmLifecyclePosture | undefined,
): boolean {
  if (lifecycle === undefined) return false;
  if (decision !== 'approve') return false;
  if (!lifecycle.commandsEnabled) return true;
  if (lifecycle.progressionEnabled) return false;
  return entry.proposal.intent.kind === 'AdvanceDay';
}

/** Whether the reason is written out: with a recovery, or beside a withheld control. */
function blockedReasonShown(
  lifecycle: IGmLifecyclePosture,
  pendingCount: number,
): boolean {
  return (
    lifecycle.recovery !== null ||
    (!lifecycle.commandsEnabled && pendingCount > 0)
  );
}

/**
 * The id of the element stating WHY a control is withheld.
 *
 * A disabled button with no reason is a dead button: the host learns
 * that the thing does not work and nothing about what would make it
 * work. `aria-describedby` is what carries that to a screen reader,
 * which is why the reason is a real rendered element with a real id
 * rather than a `data-` attribute only a test can read.
 */
const GM_BLOCKED_REASON_ID = 'gm-command-blocked-reason';

// =============================================================================
// Component
// =============================================================================

/**
 * The host's GM review surface — a list of pending guest proposals,
 * each with campaign context and an approve / veto control pair, plus a
 * Preview, Manual or GM Fix button for each of those handlers the caller
 * supplies (none is rendered without its handler).
 *
 * In `auto-approve` mode the pending queue is always empty, so the
 * surface renders an explicit empty state.
 */
export function HostGmReviewSurface({
  pending,
  onDecide,
  onPreview,
  onManualTakeover,
  onGmCorrection,
  authorityProjection,
  playerNames,
  lifecycle,
  onClearLifecycleRefusal = () => {},
  className = '',
}: HostGmReviewSurfaceProps): React.ReactElement {
  // The proposal a veto has been raised against, or null. Holding the
  // entry rather than the id keeps the dialog's summary in step with the
  // row even if the queue reorders underneath it.
  const [vetoTarget, setVetoTarget] = useState<IPendingProposal | null>(null);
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

  return (
    <div
      ref={surfaceRef}
      data-testid="host-gm-review-surface"
      // Programmatically focusable so focus has somewhere to land when the
      // control it came from no longer exists. Never in the tab order.
      tabIndex={-1}
      className={className}
    >
      <CampaignPanel title="GM Review — Pending Guest Proposals" level={3}>
        {/*
        What the host just did (umbrella 19.3). Separate from the posture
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

        {/* The always-on posture strip, so "the server will take my
          decision" is a fact the host can read rather than assume. */}
        {lifecycle && (
          <LifecycleStateBanner
            testId="gm-lifecycle-state"
            state={lifecycle.state}
            message={lifecycle.message}
          />
        )}

        {/*
        WHY a control is withheld, as a real element with a real id, so
        `aria-describedby` on the disabled button has something to point
        at. Rendered only while something is actually refused - an
        always-present reason for a surface that is working would be a
        permanent warning about nothing.
      */}
        {lifecycle && blockedReasonShown(lifecycle, pending.length) && (
          <p
            id={GM_BLOCKED_REASON_ID}
            data-testid="gm-command-blocked-reason"
            className="mb-2 text-xs text-amber-300"
          >
            {lifecycle.message}
          </p>
        )}

        {/* The typed recovery the refusal names. It commits nothing - it
          clears the local hint so the SERVER answers again - which is
          what makes it safe to offer to an actor whose last command was
          refused. */}
        {lifecycle?.recovery && (
          <Notice
            tone="info"
            className="mb-3"
            action={
              lifecycle.recovery.actionable && (
                <Button
                  ref={recoveryRef}
                  type="button"
                  variant="primary"
                  data-testid="gm-lifecycle-recovery"
                  data-recovery-code={lifecycle.recovery.code}
                  onClick={onClearLifecycleRefusal}
                >
                  {lifecycle.recovery.label}
                </Button>
              )
            }
          >
            <p data-testid="gm-lifecycle-recovery-description">
              {lifecycle.recovery.description}
            </p>
            {/*
            What the SERVER said to do, verbatim - as information, never as
            the button's label. The authority's actions are strings like
            `resync-to-active-head`, and the control only clears a local
            hint, so labelling the button with the instruction would promise
            a movement pressing it cannot perform (finding #93). Shown anyway
            because it is the only real recovery anyone has named.
          */}
            {lifecycle.recovery.serverAction && (
              <p
                data-testid="gm-lifecycle-recovery-server-action"
                data-server-action={lifecycle.recovery.serverAction}
                className="text-text-theme-secondary mt-1"
              >
                Server instruction: {lifecycle.recovery.serverAction}
              </p>
            )}
            {/*
            A rebuild has nothing to press. The stream reopens on lease
            expiry, release, or activation, so the recovery is stated and the
            button is deliberately absent.
          */}
            {!lifecycle.recovery.actionable && (
              <p
                data-testid="gm-lifecycle-recovery-wait"
                data-recovery-code={lifecycle.recovery.code}
                className="mt-2 font-medium"
              >
                {lifecycle.recovery.label}
              </p>
            )}
          </Notice>
        )}

        {pending.length === 0 ? (
          <p
            data-testid="host-gm-review-empty"
            className="text-text-theme-muted text-sm"
          >
            No proposals awaiting review.
          </p>
        ) : (
          <ul className="space-y-3">
            {/* The gate is decided PER PROPOSAL, not per surface: the
              refusal covers progression only, so it is asked against
              this proposal's intent rather than blanket-disabling the
              queue. */}
            {pending.map((entry) => {
              const refused = decisionRefused(entry, 'approve', lifecycle);
              const { proposalId, proposingPlayerId } = entry.proposal;
              return (
                <CampaignRow
                  key={proposalId}
                  data-testid={`pending-proposal-${proposalId}`}
                  level={4}
                  // What the proposal does.
                  title={entry.effectSummary}
                  facts={
                    <>
                      <CampaignFact
                        icon="c-bills"
                        word="Current balance"
                        data-testid={`proposal-balance-${proposalId}`}
                      >
                        {formatCBills(entry.balanceAtSubmit)}
                      </CampaignFact>
                      {entry.relevantStanding !== null && (
                        <span data-testid={`proposal-standing-${proposalId}`}>
                          Faction standing: {entry.relevantStanding}
                        </span>
                      )}
                      <CampaignFact icon="pilot" word="Proposing player">
                        {playerNames?.get(proposingPlayerId) ??
                          guestName(proposingPlayerId, unnamed)}
                      </CampaignFact>
                    </>
                  }
                  actions={
                    <>
                      {onPreview && (
                        <Button
                          data-testid={`preview-${proposalId}`}
                          onClick={() => onPreview(proposalId)}
                        >
                          Preview
                        </Button>
                      )}
                      <Button
                        data-testid={`approve-${proposalId}`}
                        disabled={refused}
                        // The reason rides the control, so a disabled button
                        // is not a mystery. `aria-describedby` reaches a
                        // screen reader; the `data-` attribute is only a
                        // locator.
                        aria-describedby={
                          refused ? GM_BLOCKED_REASON_ID : undefined
                        }
                        data-lifecycle-blocked={refused ? 'true' : undefined}
                        // Remembering which approve control holds focus is
                        // what lets a refusal rescue it.
                        onFocus={() => {
                          focusedApproveRef.current = proposalId;
                        }}
                        onClick={() => decide(entry, 'approve')}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        data-testid={`veto-${proposalId}`}
                        // Any other control taking focus clears the rescue
                        // target.
                        onFocus={() => {
                          focusedApproveRef.current = null;
                        }}
                        // Irreversible from the guest's side, so it opens a
                        // question instead of deciding.
                        onClick={() => setVetoTarget(entry)}
                      >
                        Veto
                      </Button>
                      {onManualTakeover && (
                        <Button
                          data-testid={`manual-takeover-${proposalId}`}
                          onClick={() => onManualTakeover(proposalId)}
                        >
                          Manual
                        </Button>
                      )}
                      {onGmCorrection && (
                        <Button
                          data-testid={`gm-correction-${proposalId}`}
                          onClick={() => onGmCorrection(proposalId)}
                        >
                          GM Fix
                        </Button>
                      )}
                    </>
                  }
                />
              );
            })}
          </ul>
        )}

        {vetoTarget && (
          <VetoConfirmationDialog
            effectSummary={vetoTarget.effectSummary}
            fallbackFocusRef={surfaceRef}
            onCancel={() => setVetoTarget(null)}
            onConfirm={() => {
              decide(vetoTarget, 'veto');
              setVetoTarget(null);
            }}
          />
        )}

        {/* Under the proposals: what waits on the host comes first. */}
        {authorityProjection && (
          <div
            data-testid="host-command-authority-projection"
            className="mt-3 flex flex-wrap gap-2 text-xs"
          >
            <p
              data-testid="host-command-authority-summary"
              className="w-full text-emerald-300"
            >
              {authorityProjection.summary}
            </p>
            <p
              data-testid="host-command-authority-path"
              className="text-text-theme-secondary w-full"
            >
              {COMMAND_PATH_LABELS[authorityProjection.commandPath]}
            </p>
            {authorityProjection.canViewPrivateGmMetadata && (
              <Badge
                data-testid="host-command-authority-private"
                variant="violet"
              >
                GM-private
              </Badge>
            )}
          </div>
        )}
      </CampaignPanel>
    </div>
  );
}
