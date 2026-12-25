import React from 'react';

import type { Transaction } from '@/types/campaign/Transaction';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Badge, Notice } from '@/components/ui';
import { KindSign, type LogKind, LogMoney } from '@/components/ui/LogKind';

import type { GmLedgerPreview } from './GmCampaignInterventionControlPlane.helpers';

import { campaignLogLine } from '../campaignLogLine';
import { CampaignLogWords } from '../CampaignLogRow';
import {
  findFundsEffect,
  findTimeEffect,
  formatCents,
  formatDate,
  formatSignedCents,
  jumpEventLines,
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

/** Players read words for the engine's domain, kind and status names. */
const DOMAIN_SIGNS: Readonly<Record<string, readonly [LogKind, string]>> = {
  economy: ['finances', 'Funds'],
  repair: ['repair', 'Repairs'],
  salvage: ['salvage', 'Salvage'],
  'post-combat': ['battle', 'Post-Battle'],
  time: ['date', 'Campaign Time'],
};
const KIND_WORDS: Readonly<Record<string, string>> = {
  fix: 'Fix',
  reload: 'Reload',
};
const STATUS_WORDS: Readonly<Record<string, string>> = {
  ready: 'Preview ready',
  'requires-manual-takeover': 'Needs manual takeover',
  blocked: 'Preview blocked',
};

/** A message of the preview, with icons for its standard words and money. */
function words(text: string): React.ReactElement {
  return <CampaignLogWords parts={campaignLogLine('technical', text).parts} />;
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
    timeEffect?.afterCampaign?.finances.balance.centsValue;
  const jumpEvents = timeEffect ? jumpEventLines(timeEffect) : [];
  const jumpCosts = timeEffect?.afterCampaign
    ? newEntryTotals(
        base.transactions,
        timeEffect.afterCampaign.finances.transactions,
      )
    : [];
  const beforeBalanceCents =
    fundsEffect?.before.balanceCents ?? base.balanceCents;

  const domain = DOMAIN_SIGNS[preview.domain];

  return (
    <CampaignPanel
      title="Correction Preview"
      data-testid="gm-ledger-preview-panel"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            {domain ? (
              <KindSign kind={domain[0]} word={domain[1]} />
            ) : (
              preview.domain
            )}
          </Badge>
          <Badge>
            {preview.kind === 'undo' ? (
              <KindSign kind="undone" word="Reversal" />
            ) : (
              (KIND_WORDS[preview.kind] ?? preview.kind)
            )}
          </Badge>
          {/* Preview status folded off the status-card bar into the live preview,
              where the GM reads it alongside the projected effect it describes. */}
          <span data-testid="gm-ledger-preview-status">
            {approvedApplied ? (
              <Badge variant="success">Correction approved</Badge>
            ) : (
              <Badge>{STATUS_WORDS[preview.status] ?? preview.status}</Badge>
            )}
          </span>
        </div>
      }
    >
      <Notice
        tone="warning"
        className="mt-3"
        data-testid="gm-ledger-approval-reason"
      >
        {approvalReason}
      </Notice>
      <p
        className="text-text-theme-primary mt-3 text-sm"
        data-testid="gm-ledger-preview-summary"
      >
        {words(preview.publicEffect?.summary ?? preview.reason ?? '')}
      </p>
      {preview.beforeSummary || preview.afterSummary ? (
        <div
          className="text-text-theme-secondary mt-3 grid gap-2 text-sm md:grid-cols-3"
          data-testid="gm-ledger-preview-state-summary"
        >
          <p>
            <span className="text-text-theme-primary font-medium">Before:</span>{' '}
            {words(preview.beforeSummary ?? 'No prior state summary')}
          </p>
          <p>
            <span className="text-text-theme-primary font-medium">After:</span>{' '}
            {words(preview.afterSummary ?? 'No projected state summary')}
          </p>
          <p>
            <span className="text-text-theme-primary font-medium">Result:</span>{' '}
            {words(preview.resultingStateSummary ?? 'No public result summary')}
          </p>
        </div>
      ) : null}
      {afterBalanceCents !== undefined ? (
        <p
          className="text-text-theme-secondary mt-2 font-mono text-sm"
          data-testid="gm-ledger-preview-net-effect"
        >
          <LogMoney
            text={`${formatCents(beforeBalanceCents)} -> ${formatCents(afterBalanceCents)} (${formatSignedCents(afterBalanceCents - beforeBalanceCents)})`}
          />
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
                  {label}: <LogMoney text={formatSignedCents(cents)} />
                </li>
              ))}
            </ul>
          ) : null}
          {timeEffect.externalEffects.length > 0 ? (
            <JumpList
              title="People"
              testId="gm-ledger-preview-external-effects"
            >
              {timeEffect.externalEffects.map((effect) => (
                <li key={effect.ref}>{words(effect.summary)}</li>
              ))}
            </JumpList>
          ) : null}
          {jumpEvents.length > 0 ? (
            <JumpList title="Events" testId="gm-ledger-preview-events">
              {jumpEvents.map(({ text, from, to, severity }) => (
                <li key={text} className={EVENT_TONES[severity]}>
                  <span className="font-mono">
                    {from === to
                      ? formatDate(from)
                      : `${formatDate(from)} to ${formatDate(to)}`}
                  </span>{' '}
                  {words(text)}
                </li>
              ))}
            </JumpList>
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
    </CampaignPanel>
  );
}

const EVENT_TONES = {
  info: '',
  warning: 'text-amber-300',
  critical: 'text-red-300',
} as const;

/** A titled list of a jump's effects; a long one scrolls. */
function JumpList({
  title,
  testId,
  children,
}: {
  readonly title: string;
  readonly testId: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mt-3">
      <h4 className="text-text-theme-primary text-sm font-medium">{title}</h4>
      <ul
        className="text-text-theme-secondary mt-1 max-h-80 list-disc space-y-1 overflow-y-auto pl-5 text-sm"
        data-testid={testId}
        // Scrollable without a focusable child, so it takes the keys itself.
        tabIndex={0}
        aria-label={title}
      >
        {children}
      </ul>
    </div>
  );
}

export function ManualTakeoverPanel({
  manualTakeover,
}: {
  readonly manualTakeover: ManualTakeoverState;
}): React.ReactElement {
  return (
    <Notice
      tone="warning"
      title={manualTakeover.reason}
      data-testid="gm-ledger-manual-status"
    >
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {manualTakeover.conflicts.map((conflict) => (
          <li key={conflict}>{conflict}</li>
        ))}
      </ul>
    </Notice>
  );
}
