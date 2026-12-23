/** @spec openspec/specs/campaign-replication/spec.md */
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';

/**
 * Terminal combat outcomes across the two stores. The match store marks an
 * outcome published once a subscriber consumed it; a journal campaign
 * records the consequences and an inbox receipt in one transaction
 * (`appendCampaignCombatOutcomeBatch`), and a redelivery is answered from
 * that receipt without appending. So:
 *
 * - published with no receipt in a journal campaign: the outcome is lost;
 * - a receipt whose consequence batch is missing or different: a
 *   redelivery is answered "duplicate" while the consequences are absent;
 * - received but not yet marked: a retry is a no-op (counted, valid);
 * - pending with no receipt: delivery is still owed (valid).
 *
 * Joining outbox to inbox and version conflicts belong to the link
 * inventory (`battleLinks`); this module only adds the delivery checks.
 */
import type { IHostedDeliveryCounts } from './deliveryTypes';

import { type IDeliveryContext, report, rowsOf, str } from './deliveryContext';
import { DeliveryIssueCode as Code } from './deliveryTypes';

/** Inbox column -> journal batch column that must hold the same value. */
const BATCH_FIELDS = [
  ['command_digest', 'command_digest'],
  ['first_stream_revision', 'first_stream_revision'],
  ['last_stream_revision', 'last_stream_revision'],
  ['first_commit_position', 'first_commit_position'],
  ['last_commit_position', 'last_commit_position'],
] as const;

/** Every inbox receipt must name its own committed consequence batch. */
export function checkInboxBatches(ctx: IDeliveryContext): number {
  const inbox = rowsOf(ctx.campaign, 'campaign_combat_outcome_inbox');
  const batches = new Map(
    rowsOf(ctx.campaign, 'event_journal_batches').map((row) => [
      str(row, 'command_id'),
      row,
    ]),
  );
  for (const row of inbox) {
    const outcomeId = str(row, 'outcome_id');
    const batch = batches.get(str(row, 'command_id'));
    if (!batch) {
      report(
        ctx,
        Code.InboxBatchMissing,
        outcomeId,
        { sqlite: [row.ref] },
        'command_id names no journal batch',
      );
      continue;
    }
    const differing: string[] = BATCH_FIELDS.filter(
      ([own, theirs]) => row.cells[own] !== batch.cells[theirs],
    ).map(([own]) => own);
    if (str(batch, 'stream_type') !== CAMPAIGN_STREAM_TYPE)
      differing.push('stream_type');
    if (str(batch, 'stream_id') !== str(row, 'campaign_id'))
      differing.push('campaign_id');
    if (differing.length > 0)
      report(
        ctx,
        Code.InboxBatchMismatch,
        outcomeId,
        { sqlite: [row.ref, batch.ref] },
        `differs from its batch in ${differing.join(', ')}`,
      );
  }
  return inbox.length;
}

function journalHoldsCampaign(ctx: IDeliveryContext, campaignId: string) {
  return rowsOf(ctx.campaign, 'event_journal_batches').some(
    (row) =>
      str(row, 'stream_type') === CAMPAIGN_STREAM_TYPE &&
      str(row, 'stream_id') === campaignId,
  );
}

export function checkOutcomeDelivery(
  ctx: IDeliveryContext,
): Pick<
  IHostedDeliveryCounts,
  'outcomesPending' | 'outcomesPublished' | 'outcomesReceivedAwaitingMark'
> {
  const counts = {
    outcomesPending: 0,
    outcomesPublished: 0,
    outcomesReceivedAwaitingMark: 0,
  };
  for (const battle of ctx.links?.battles ?? []) {
    const outbox = battle.outbox;
    if (!outbox) continue;
    const received = battle.inbox.length > 0;
    if (!outbox.published) {
      counts.outcomesPending += 1;
      if (received) counts.outcomesReceivedAwaitingMark += 1;
      continue;
    }
    counts.outcomesPublished += 1;
    const campaignId = battle.hostedCampaignId;
    if (received || campaignId === null) continue;
    const journal =
      ctx.campaign !== null && journalHoldsCampaign(ctx, campaignId);
    report(
      ctx,
      journal
        ? Code.OutcomePublishedUnreceived
        : Code.OutcomeDeliveryUnverifiable,
      battle.matchId,
      { sqlite: [outbox.ref] },
      journal
        ? `outcome version ${outbox.outcomeVersion} marked published; the campaign journal holds no inbox receipt`
        : `outcome version ${outbox.outcomeVersion} marked published; the campaign journal is not in the copy`,
    );
  }
  return counts;
}
