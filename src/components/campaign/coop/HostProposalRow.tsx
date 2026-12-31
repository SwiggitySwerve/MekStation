import React, { useEffect, useState } from 'react';

import type { IGmLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { GmDecision } from '@/types/campaign/CoopCampaign';

import { CampaignRow } from '@/components/campaign/CampaignRow';
import { Button } from '@/components/ui';
import { formatCBills } from '@/types/campaign/Money';

import { VetoConfirmationDialog } from './VetoConfirmationDialog';

/** The id of the element that says why a control is withheld. */
export const GM_BLOCKED_REASON_ID = 'gm-command-blocked-reason';

/**
 * How long a sent decision keeps the row's buttons off without an answer. Some
 * refusals leave the proposal waiting and reach this window as no posture (a
 * save the server could not confirm), so the buttons have to come back.
 */
export const ANSWER_WAIT_MS = 10_000;

/**
 * Whether the window has no connection to send a decision over. A refusal of
 * the server always names a recovery; a lost connection has none.
 */
function isCutOff(lifecycle: IGmLifecyclePosture | undefined): boolean {
  return (
    lifecycle !== undefined &&
    !lifecycle.commandsEnabled &&
    lifecycle.recovery === null
  );
}

/**
 * Whether the server would refuse this approval right now.
 *
 *   - `CAMPAIGN_NOT_CONVERGED` is checked against the intent: only an
 *     `AdvanceDay` is refused, so only that approval is withheld.
 *   - a rebuild or a stale branch is decided before the intent is read, so
 *     every approval is refused.
 *
 * A veto appends no campaign event, so neither withholds it: the host may
 * still clear the queue. Only a window that is cut off withholds both.
 */
function approvalRefused(
  entry: IPendingProposal,
  lifecycle: IGmLifecyclePosture | undefined,
): boolean {
  if (lifecycle === undefined) return false;
  if (!lifecycle.commandsEnabled) return true;
  if (lifecycle.progressionEnabled) return false;
  return entry.proposal.intent.kind === 'AdvanceDay';
}

/**
 * What approving takes, from the proposal alone. No balance afterwards: the one
 * the entry carries is from when it was proposed, and another decision can have
 * changed it since. Null where the proposal names no amount.
 */
function approvalEffect({ proposal: { intent } }: IPendingProposal) {
  switch (intent.kind) {
    case 'SpendFunds':
      return `${formatCBills(intent.payload.amount)} from the balance`;
    case 'AllocateSalvage':
      return `${formatCBills(intent.payload.value)} from the salvage pool`;
    default:
      return null;
  }
}

/** One named value of a proposal. */
function Fact({
  label,
  children,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap gap-x-1.5">
      <dt className="text-text-theme-secondary">{label}</dt>
      <dd
        data-testid={testId}
        className="text-text-theme-primary min-w-0 [overflow-wrap:anywhere] tabular-nums"
      >
        {children}
      </dd>
    </div>
  );
}

interface HostProposalRowProps {
  readonly entry: IPendingProposal;
  readonly proposer: string;
  readonly lifecycle?: IGmLifecyclePosture;
  readonly onDecide: (decision: GmDecision) => void;
  /** Which of the two decisions has the focus, for the rescue after a refusal. */
  readonly onDecisionFocus: (decision: GmDecision) => void;
  /** Takes the focus from a button that a sent decision turned off. */
  readonly surfaceRef: React.RefObject<HTMLElement | null>;
}

/**
 * A proposal that waits for the host: what it does, what approving takes, the
 * balance it was made on, and Veto and Approve. A sent decision turns both off
 * until the row leaves the queue, a refusal arrives or `ANSWER_WAIT_MS` passes.
 */
export function HostProposalRow({
  entry,
  proposer,
  lifecycle,
  onDecide,
  onDecisionFocus,
  surfaceRef,
}: HostProposalRowProps): React.ReactElement {
  const { proposalId } = entry.proposal;
  const [asksVeto, setAsksVeto] = useState(false);
  const [sent, setSent] = useState<{
    readonly decision: GmDecision;
    readonly overdue: boolean;
  } | null>(null);
  const cutOff = isCutOff(lifecycle);
  const refused = approvalRefused(entry, lifecycle);
  const refusalStanding =
    lifecycle !== undefined && lifecycle.recovery !== null;
  const waits = sent !== null && !sent.overdue;
  const effect = approvalEffect(entry);
  const sentId = `proposal-sent-${proposalId}`;
  // Nothing can be sent or answered any more.
  if (cutOff && asksVeto) setAsksVeto(false);
  if (cutOff && sent) setSent(null);

  // The refusal says why, and the proposal still waits.
  useEffect(() => {
    if (refusalStanding) setSent(null);
  }, [refusalStanding]);

  useEffect(() => {
    if (!sent || sent.overdue) return undefined;
    const focused = document.activeElement;
    if (
      focused === null ||
      focused === document.body ||
      (focused instanceof HTMLButtonElement && focused.disabled)
    )
      surfaceRef.current?.focus({ preventScroll: true });
    const timer = setTimeout(
      () => setSent({ ...sent, overdue: true }),
      ANSWER_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [sent, surfaceRef]);

  const decide = (decision: GmDecision): void => {
    setAsksVeto(false);
    setSent({ decision, overdue: false });
    onDecide(decision);
  };
  /** What a button that is off is described by. */
  const reason = (withheld: boolean): string | undefined =>
    withheld ? GM_BLOCKED_REASON_ID : waits ? sentId : undefined;

  return (
    <CampaignRow
      data-testid={`pending-proposal-${proposalId}`}
      level={4}
      title={entry.effectSummary}
      actions={
        <>
          <Button
            variant="danger"
            data-testid={`veto-${proposalId}`}
            disabled={cutOff || waits}
            aria-describedby={reason(cutOff)}
            data-lifecycle-blocked={cutOff ? 'true' : undefined}
            onFocus={() => onDecisionFocus('veto')}
            // Irreversible from the guest's side, so it opens a question
            // instead of deciding.
            onClick={() => setAsksVeto(true)}
          >
            Veto
          </Button>
          <Button
            variant="primary"
            data-testid={`approve-${proposalId}`}
            disabled={refused || waits}
            aria-describedby={reason(refused)}
            data-lifecycle-blocked={refused ? 'true' : undefined}
            onFocus={() => onDecisionFocus('approve')}
            onClick={() => decide('approve')}
          >
            Approve
          </Button>
        </>
      }
    >
      <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-0.5 text-sm">
        <Fact label="Proposed By">{proposer}</Fact>
        {effect && (
          <Fact
            label="Approving Takes"
            data-testid={`proposal-effect-${proposalId}`}
          >
            {effect}
          </Fact>
        )}
        <Fact
          label="Balance When Proposed"
          data-testid={`proposal-balance-${proposalId}`}
        >
          {formatCBills(entry.balanceAtSubmit)}
        </Fact>
        {entry.relevantStanding !== null && (
          <Fact
            label="Faction Standing"
            data-testid={`proposal-standing-${proposalId}`}
          >
            {entry.relevantStanding}
          </Fact>
        )}
      </dl>
      {sent && (
        <p
          id={sentId}
          data-testid={sentId}
          className="text-text-theme-secondary mt-1 text-sm"
        >
          {sent.decision === 'veto' ? 'Veto sent.' : 'Approval sent.'}{' '}
          {sent.overdue
            ? 'No answer yet. You can decide again.'
            : 'Waiting for the answer.'}
        </p>
      )}
      {asksVeto && (
        <VetoConfirmationDialog
          effectSummary={entry.effectSummary}
          fallbackFocusRef={surfaceRef}
          onCancel={() => setAsksVeto(false)}
          onConfirm={() => decide('veto')}
        />
      )}
    </CampaignRow>
  );
}
