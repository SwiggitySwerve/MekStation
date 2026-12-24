import type { ActionLedger } from '@/lib/interventions/ActionLedger';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IGmCampaignInterventionCommandPayload,
  IGmCampaignInterventionDomainPayload,
  IGmCampaignInterventionState,
  IGmCampaignProjectedEffect,
  IGmCampaignPublicEffect,
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmTimeCascadeInterventionCommandPayload,
  IGmTimeCascadeInterventionDomainPayload,
  IGmTimeCascadeInterventionState,
  IGmTimeCascadeProjectedEffect,
  IGmTimeCascadePublicEffect,
  IGmVisibleActionLedgerRecord,
  IInterventionLedgerCommand,
  IPlayerVisibleActionLedgerRecord,
} from '@/types/interventions';

import { signFor } from '@/lib/campaign/fastForward/invariants/ledger';
import { starMap } from '@/lib/starmap/starMap';
import { Money } from '@/types/campaign/Money';
import {
  type Transaction,
  TransactionType,
} from '@/types/campaign/Transaction';

export const FUNDS_REVERSAL_ID = 'gm-ledger-funds-reversal';
export const TIME_CASCADE_ID = 'gm-ledger-time-cascade';
export const GM_ACTOR_ID = 'gm-browser-control-plane';

export type GmLedgerPublicEffect =
  | IGmCampaignPublicEffect
  | IGmTimeCascadePublicEffect;

export type GmLedgerDomainPayload =
  | IGmCampaignInterventionDomainPayload
  | IGmTimeCascadeInterventionDomainPayload;

export type GmCampaignPreview = IGmCascadePreview<
  IGmPrivateMetadata,
  IGmCampaignPublicEffect,
  IGmCampaignInterventionDomainPayload
>;

export type GmTimeCascadePreview = IGmCascadePreview<
  IGmPrivateMetadata,
  IGmTimeCascadePublicEffect,
  IGmTimeCascadeInterventionDomainPayload
>;

export type GmLedgerPreview = IGmCascadePreview<
  IGmPrivateMetadata,
  GmLedgerPublicEffect,
  GmLedgerDomainPayload
>;

export type PlayerLedgerRow =
  IPlayerVisibleActionLedgerRecord<GmLedgerPublicEffect>;

export type GmLedgerRow = IGmVisibleActionLedgerRecord<
  GmLedgerPublicEffect,
  IGmPrivateMetadata,
  GmLedgerDomainPayload
>;

/** What the entry did to the balance, in signed cents. */
export function entryEffectCents(entry: Transaction): number {
  return signFor(entry.type) * entry.amount.centsValue;
}

/** What the entries in `after` but not in `before` cost or paid, by type. */
export function newEntryTotals(
  before: readonly Transaction[],
  after: readonly Transaction[],
): readonly { readonly label: string; readonly cents: number }[] {
  const known = new Set(before.map((entry) => entry.id));
  const totals = new Map<TransactionType, number>();
  for (const entry of after) {
    if (known.has(entry.id)) continue;
    totals.set(
      entry.type,
      (totals.get(entry.type) ?? 0) + entryEffectCents(entry),
    );
  }
  return Array.from(totals, ([type, cents]) => ({
    label: type
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' '),
    cents,
  })).filter(({ cents }) => cents !== 0);
}

/** A suffix that keeps two approvals of the same correction apart. */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The command that moves the balance by `amountCents` against one finance
 * entry, under a new transaction id. The amount is signed and booked as
 * `Income`, the only additive type, so the transaction list still sums to
 * the balance.
 */
export function buildFundsReversalCommand({
  actorId,
  campaign,
  entry,
  amountCents,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly entry: Transaction;
  readonly amountCents: number;
  readonly reason: string;
}): IInterventionLedgerCommand<IGmCampaignInterventionCommandPayload> {
  return {
    domain: 'economy',
    kind: 'undo',
    actorId,
    targetRefs: [`campaign:${campaign.id}:finances`],
    payload: {
      correction: {
        family: 'funds-transaction',
        transactionId: `${FUNDS_REVERSAL_ID}-${uniqueSuffix()}`,
        amountCents,
        description: `GM reversal of: ${entry.description}`,
        transactionType: TransactionType.Income,
        date: campaign.currentDate.toISOString(),
      },
      privateMetadata: { reason },
      publicSummary: `Funds corrected by ${formatSignedCents(amountCents)}.`,
    },
  };
}

export function buildTimeCascadeCommand({
  actorId,
  campaign,
  days,
  destinationSystemId,
  reason,
  now,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly days: number;
  readonly destinationSystemId?: string;
  readonly reason: string;
  readonly now: () => string;
}): IInterventionLedgerCommand<IGmTimeCascadeInterventionCommandPayload> {
  const destination = destinationSystemId
    ? starMap().findSystem(destinationSystemId, campaign.currentDate)
    : undefined;
  return {
    domain: 'time',
    kind: 'fix',
    actorId,
    targetRefs: [`campaign:${campaign.id}:currentDate`],
    payload: {
      correction: {
        family: 'time-advance',
        days,
        destinationSystemId,
        baseUpdatedAt: campaign.updatedAt,
        baseCurrentDate: campaign.currentDate.toISOString(),
        generatedAt: now(),
      },
      privateMetadata: { reason },
      publicSummary: `Campaign time corrected by ${days} day${days === 1 ? '' : 's'}${destination ? `, with a journey to ${destination.name}` : ''}.`,
    },
  };
}

export function refreshLedgerRows(
  actionLedger: ActionLedger,
  setPlayerRows: (rows: readonly PlayerLedgerRow[]) => void,
  setGmRows: (rows: readonly GmLedgerRow[]) => void,
): void {
  setPlayerRows(actionLedger.projectForPlayer<GmLedgerPublicEffect>());
  setGmRows(
    actionLedger.projectForGm<
      GmLedgerPublicEffect,
      IGmPrivateMetadata,
      GmLedgerDomainPayload
    >(),
  );
}

export function buildPersistedCampaignEventRows(
  events: readonly IGmCampaignProjectedEffect[] | undefined,
  timeEvents: readonly IGmTimeCascadeProjectedEffect[] | undefined,
  createdAt: string,
  actorId: string = GM_ACTOR_ID,
): {
  readonly playerRows: readonly PlayerLedgerRow[];
  readonly gmRows: readonly GmLedgerRow[];
} {
  const campaignRows: PlayerLedgerRow[] = (events ?? []).map(
    (event, index) => ({
      id: `persisted:${event.interventionId ?? event.type}:${index}`,
      sequence: index + 1,
      recordKind: 'gm-intervention',
      actorId,
      actorRole: 'gm',
      domain: event.domain,
      action: 'fix',
      status: 'approved',
      targetRefs: event.changedStateRefs,
      publicEffect: {
        summary: event.publicSummary,
        family: event.family,
        changedStateRefs: event.changedStateRefs,
      },
      interventionRecordId: event.interventionId,
      createdAt,
      approvedAt: createdAt,
    }),
  );
  const timeRows: PlayerLedgerRow[] = (timeEvents ?? []).map(
    (event, index) => ({
      id: `persisted:${event.interventionId ?? event.type}:time:${index}`,
      sequence: campaignRows.length + index + 1,
      recordKind: 'gm-intervention',
      actorId,
      actorRole: 'gm',
      domain: event.domain,
      action: 'fix',
      status: 'approved',
      targetRefs: event.changedStateRefs,
      publicEffect: {
        summary: event.publicSummary,
        family: event.family,
        days: event.days,
        fromDate: event.before.currentDate,
        toDate: event.after.currentDate,
        fromSystemId: event.before.currentSystemId,
        toSystemId: event.after.currentSystemId,
        changedStateRefs: event.changedStateRefs,
      },
      interventionRecordId: event.interventionId,
      createdAt,
      approvedAt: createdAt,
    }),
  );
  const playerRows = [...campaignRows, ...timeRows];

  return {
    playerRows,
    gmRows: playerRows.map((row) => ({ ...row })),
  };
}

/**
 * The rows a GM ledger shows: the persisted rows in order, with the first
 * row replaced by the session row of the same intervention (the session row
 * carries the GM-private metadata the saved effect never holds), then the
 * session rows no persisted row names (a manual takeover, or an approval the
 * campaign has not written back yet). Persisted rows without an intervention
 * id (older saves) and additional effects of one intervention are always kept.
 * Sequences are renumbered 1..n so the row test ids stay unique across both sources.
 */
export function mergeLedgerRows<
  TRow extends {
    readonly sequence: number;
    readonly interventionRecordId?: string;
  },
>(persisted: readonly TRow[], session: readonly TRow[]): TRow[] {
  const sessionByIntervention = new Map<string, TRow>();
  for (const row of session) {
    if (row.interventionRecordId) {
      sessionByIntervention.set(row.interventionRecordId, row);
    }
  }
  const used = new Set<TRow>();
  const merged = persisted.map((row) => {
    const match = row.interventionRecordId
      ? sessionByIntervention.get(row.interventionRecordId)
      : undefined;
    if (!match || used.has(match)) return row;
    used.add(match);
    return match;
  });
  return [...merged, ...session.filter((row) => !used.has(row))].map(
    (row, index) => ({ ...row, sequence: index + 1 }),
  );
}

export function findFundsEffect(
  events: readonly unknown[],
): Extract<
  IGmCampaignProjectedEffect,
  { readonly family: 'funds-transaction' }
> | null {
  for (const event of events) {
    if (
      event &&
      typeof event === 'object' &&
      (event as { family?: unknown }).family === 'funds-transaction'
    ) {
      return event as Extract<
        IGmCampaignProjectedEffect,
        { readonly family: 'funds-transaction' }
      >;
    }
  }
  return null;
}

export function findTimeEffect(
  events: readonly unknown[],
): IGmTimeCascadeProjectedEffect | null {
  for (const event of events) {
    if (
      event &&
      typeof event === 'object' &&
      (event as { family?: unknown }).family === 'time-advance'
    ) {
      return event as IGmTimeCascadeProjectedEffect;
    }
  }
  return null;
}

/** One line of what a jump's days did, and the days it happened on. */
export interface IGmJumpEventLine {
  readonly text: string;
  readonly from: string;
  readonly to: string;
  readonly severity: 'info' | 'warning' | 'critical';
}

/** Money lines the preview already adds up by type. */
const COSTED_EVENTS: ReadonlySet<string> = new Set([
  'daily_costs',
  'transaction',
]);

/** Every event of the jump in order, one line for each different text. */
export function jumpEventLines(
  effect: IGmTimeCascadeProjectedEffect,
): readonly IGmJumpEventLine[] {
  const lines = new Map<string, IGmJumpEventLine>();
  let next = 0;
  for (const day of effect.daySummaries) {
    const events = effect.generatedEvents.slice(next, next + day.eventCount);
    next += day.eventCount;
    for (const { type, description, severity } of events) {
      if (!description || COSTED_EVENTS.has(type)) continue;
      const known = lines.get(description);
      lines.set(description, {
        text: description,
        from: known?.from ?? day.processedDate,
        to: day.processedDate,
        severity,
      });
    }
  }
  return Array.from(lines.values());
}

export function formatCents(cents: number): string {
  return Money.fromCents(cents).format();
}

export function formatSignedCents(cents: number): string {
  const formatted = formatCents(Math.abs(cents));
  return cents < 0 ? `-${formatted}` : `+${formatted}`;
}

export function formatDate(value: string): string {
  return value.slice(0, 10);
}

export type GmCampaignUpdate = Partial<
  IGmCampaignInterventionState & IGmTimeCascadeInterventionState
>;
