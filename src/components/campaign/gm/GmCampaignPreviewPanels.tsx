import React from 'react';

import type { Transaction } from '@/types/campaign/Transaction';

import { Badge } from '@/components/ui';

import type { GmLedgerPreview } from './GmCampaignInterventionControlPlane.helpers';

import {
  findFundsEffect,
  findTimeEffect,
  formatCents,
  formatDate,
  formatSignedCents,
  newEntryTotals,
} from './GmCampaignInterventionControlPlane.helpers';

export interface ManualTakeoverState {
  readonly reason: string;
  readonly conflicts: readonly string[];
}

/** The campaign facts the preview was computed from. */
export interface IGmPreviewBase {
  readonly balanceCents: number;
  readonly date: string;
  readonly transactions: readonly Transaction[];
}

export function GmPreviewPanel({
  preview,
  base,
  approvalReason,
  approvedApplied = false,
}: {
  readonly preview: GmLedgerPreview;
  readonly base: IGmPreviewBase;
  // The approval-blocked reason folds into the live preview because it is only
  // meaningful while a preview is on screen — it never stands on its own card.
  readonly approvalReason?: string | null;
  /**
   * True once this preview's correction has been approved and applied — the
   * card swaps its stale 'ready' tag for a green 'approved' one so the state
   * the GM reads matches the state the campaign is in (re-audit UXF-05).
   */
  readonly approvedApplied?: boolean;
}): React.ReactElement {
  const fundsEffect = findFundsEffect(preview.projectedEvents);
  const timeEffect = findTimeEffect(preview.projectedEvents);
  // A time jump's balance is the one in the campaign the preview computed.
  const afterBalanceCents =
    fundsEffect?.after.balanceCents ??
    timeEffect?.afterCampaign.finances.balance.centsValue;
  const jumpCosts = timeEffect
    ? newEntryTotals(
        base.transactions,
        timeEffect.afterCampaign.finances.transactions,
      )
    : [];
  const beforeBalanceCents =
    fundsEffect?.before.balanceCents ?? base.balanceCents;

  return (
    <div
      className="border-border-theme bg-surface-base rounded-md border p-4"
      data-testid="gm-ledger-preview-panel"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{preview.domain}</Badge>
        <Badge>{preview.kind}</Badge>
        {/* Preview status folded off the status-card bar into the live preview,
            where the GM reads it alongside the projected effect it describes. */}
        <span data-testid="gm-ledger-preview-status">
          {approvedApplied ? (
            <Badge variant="success">approved</Badge>
          ) : (
            <Badge>{preview.status}</Badge>
          )}
        </span>
      </div>
      {approvalReason ? (
        <p
          className="mt-3 text-sm text-amber-300"
          data-testid="gm-ledger-approval-reason"
        >
          {approvalReason}
        </p>
      ) : null}
      <p
        className="text-text-theme-primary mt-3 text-sm"
        data-testid="gm-ledger-preview-summary"
      >
        {preview.publicEffect?.summary ?? preview.reason}
      </p>
      {preview.beforeSummary || preview.afterSummary ? (
        <div
          className="text-text-theme-secondary mt-3 grid gap-2 text-sm md:grid-cols-3"
          data-testid="gm-ledger-preview-state-summary"
        >
          <p>
            <span className="text-text-theme-primary font-medium">Before:</span>{' '}
            {preview.beforeSummary ?? 'No prior state summary'}
          </p>
          <p>
            <span className="text-text-theme-primary font-medium">After:</span>{' '}
            {preview.afterSummary ?? 'No projected state summary'}
          </p>
          <p>
            <span className="text-text-theme-primary font-medium">Result:</span>{' '}
            {preview.resultingStateSummary ?? 'No public result summary'}
          </p>
        </div>
      ) : null}
      {afterBalanceCents !== undefined ? (
        <p
          className="text-text-theme-secondary mt-2 font-mono text-sm"
          data-testid="gm-ledger-preview-net-effect"
        >
          {formatCents(beforeBalanceCents)} -&gt;{' '}
          {formatCents(afterBalanceCents)} (
          {formatSignedCents(afterBalanceCents - beforeBalanceCents)})
        </p>
      ) : null}
      {fundsEffect ? (
        <p
          className="text-text-theme-secondary mt-2 font-mono text-sm"
          data-testid="gm-ledger-preview-date"
        >
          {formatDate(base.date)} -&gt; {formatDate(base.date)} (date unchanged)
        </p>
      ) : null}
      {timeEffect ? (
        <>
          <p
            className="text-text-theme-secondary mt-2 font-mono text-sm"
            data-testid="gm-ledger-preview-time-effect"
          >
            {formatDate(timeEffect.before.currentDate)} -&gt;{' '}
            {formatDate(timeEffect.after.currentDate)} ({timeEffect.days}{' '}
            {timeEffect.days === 1 ? 'day' : 'days'})
          </p>
          {jumpCosts.length > 0 ? (
            <ul
              className="text-text-theme-secondary mt-2 list-disc space-y-1 pl-5 text-sm"
              data-testid="gm-ledger-preview-costs"
            >
              {jumpCosts.map(({ label, cents }) => (
                <li
                  key={label}
                  className={cents < 0 ? 'text-red-300' : 'text-emerald-300'}
                >
                  {label}: {formatSignedCents(cents)}
                </li>
              ))}
            </ul>
          ) : null}
          {timeEffect.externalEffects.length > 0 ? (
            <ul
              className="text-text-theme-secondary mt-2 list-disc space-y-1 pl-5 text-sm"
              data-testid="gm-ledger-preview-external-effects"
            >
              {timeEffect.externalEffects.map((effect) => (
                <li key={effect.ref}>{effect.summary}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      {preview.privateMetadata ? (
        <div
          className="mt-3 text-sm text-amber-200"
          data-testid="gm-ledger-preview-private"
        >
          <p>{preview.privateMetadata.reason}</p>
          {preview.privateMetadata.defaultOutcome ? (
            <p>{preview.privateMetadata.defaultOutcome}</p>
          ) : null}
        </div>
      ) : null}
      {preview.conflicts.length > 0 ? (
        <ul
          className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-300"
          data-testid="gm-ledger-preview-conflicts"
        >
          {preview.conflicts.map((conflict) => (
            <li key={conflict.code}>{conflict.message}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ManualTakeoverPanel({
  manualTakeover,
}: {
  readonly manualTakeover: ManualTakeoverState;
}): React.ReactElement {
  return (
    <div
      className="border-border-theme bg-surface-base rounded-md border p-4"
      data-testid="gm-ledger-manual-status"
    >
      <p className="text-text-theme-primary text-sm font-semibold">
        {manualTakeover.reason}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-300">
        {manualTakeover.conflicts.map((conflict) => (
          <li key={conflict}>{conflict}</li>
        ))}
      </ul>
    </div>
  );
}
