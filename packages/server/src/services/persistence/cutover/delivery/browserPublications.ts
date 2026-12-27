/**
 * A terminal-event mismatch inside a present log, unverified items and
 * pending/processed conflicts are already raised by the browser inventory
 * and the reconcile join; publications without a campaign are skirmishes.
 */
import {
  outcomePublicationRecordSchema,
  type IOutcomePublicationRecord,
} from '@/engine/combatOutcomeJournal';
import {
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  BrowserInventoryStatus,
  buildBrowserInventory,
  type IBrowserInventory,
  type IBrowserInventoryItem,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import { browserRef, readItemValue } from '../reconcile/reconcileContext';
import { type IDeliveryContext, report } from './deliveryContext';
import {
  DeliveryIssueCode as Code,
  type ICopiedDeliveryCounts,
} from './deliveryTypes';

/** The browser counts before any publication is read. */
export const NO_PUBLICATIONS: ICopiedDeliveryCounts['browser'] = {
  publicationsPending: 0,
  publicationsAcknowledged: 0,
  pendingAlreadyApplied: 0,
};

const ledgerKey = (campaignId: string, matchId: string) =>
  JSON.stringify([campaignId, matchId]);

/** Campaign ids and (campaign, match) ledger entries in either store. */
function ledgers(ctx: IDeliveryContext, inventory: IBrowserInventory) {
  const campaigns = new Set<string>();
  const held = new Set<string>();
  for (const identity of ctx.links?.campaigns ?? []) {
    campaigns.add(identity.campaignId);
    for (const matchId of [
      ...identity.pendingOutcomeMatchIds,
      ...identity.processedBattleIds,
    ])
      held.add(ledgerKey(identity.campaignId, matchId));
  }
  for (const item of inventory.items) {
    if (
      (item.kind === Kind.ActiveCampaignCopy ||
        item.kind === Kind.CampaignRecord) &&
      item.id
    )
      campaigns.add(item.id);
    if (
      (item.kind === Kind.PendingOutcome ||
        item.kind === Kind.ProcessedOutcome) &&
      item.id &&
      item.campaignId
    )
      held.add(ledgerKey(item.campaignId, item.id));
  }
  return { campaigns, held };
}

/** Match id -> the campaign its opening names (null for a skirmish). */
function eventLogs(
  snapshot: IBrowserStoreSnapshot,
  inventory: IBrowserInventory,
): Map<string, string | null> {
  const logs = new Map<string, string | null>();
  for (const item of inventory.items) {
    if (item.kind !== Kind.MatchEvent) continue;
    const matchId = item.links.find((link) => link.kind === LinkKind.Match)?.id;
    if (!matchId) continue;
    if (!logs.has(matchId)) logs.set(matchId, null);
    const event = readItemValue(snapshot, item, '.event') as
      | { type?: unknown; payload?: { config?: { campaignId?: unknown } } }
      | undefined;
    const campaignId = event?.payload?.config?.campaignId;
    if (
      event?.type === GameEventType.GameCreated &&
      typeof campaignId === 'string' &&
      campaignId.length > 0
    )
      logs.set(matchId, campaignId);
  }
  return logs;
}

function readPublication(
  snapshot: IBrowserStoreSnapshot,
  item: IBrowserInventoryItem,
): IOutcomePublicationRecord | null {
  const parsed = outcomePublicationRecordSchema.safeParse(
    readItemValue(snapshot, item),
  );
  return parsed.success ? parsed.data : null;
}

export function checkBrowserPublications(
  ctx: IDeliveryContext,
  snapshot: IBrowserStoreSnapshot,
): {
  readonly proof: string | null;
  readonly counts: ICopiedDeliveryCounts['browser'];
} {
  const counts = { ...NO_PUBLICATIONS };
  const built = buildBrowserInventory(snapshot);
  if (!built.ok) {
    report(
      ctx,
      Code.BrowserSnapshotRefused,
      null,
      {},
      [...new Set(built.refusals.map((refusal) => refusal.code))].join(', '),
    );
    return { proof: null, counts };
  }
  const inventory = built.inventory;
  const logs = eventLogs(snapshot, inventory);
  const { campaigns, held } = ledgers(ctx, inventory);
  for (const item of inventory.items) {
    if (
      item.kind !== Kind.OutcomePublication ||
      item.status !== BrowserInventoryStatus.Verified
    )
      continue;
    const publication = readPublication(snapshot, item);
    if (!publication) continue;
    const { matchId, state } = publication;
    const pending = state === 'pending';
    if (pending) counts.publicationsPending += 1;
    else counts.publicationsAcknowledged += 1;
    const refs = { browser: [browserRef(item)] };
    if (!logs.has(matchId)) {
      if (pending)
        report(
          ctx,
          Code.BrowserPublicationLogMissing,
          matchId,
          refs,
          'pending publication with no event records',
        );
      continue;
    }
    const campaignId = logs.get(matchId) ?? null;
    if (campaignId === null) continue;
    const applied = held.has(ledgerKey(campaignId, matchId));
    if (applied) {
      if (pending) counts.pendingAlreadyApplied += 1;
      continue;
    }
    if (!campaigns.has(campaignId)) {
      report(
        ctx,
        Code.BrowserPublicationCampaignAbsent,
        matchId,
        refs,
        `${state} publication; its campaign is in no store`,
      );
    } else if (!pending) {
      report(
        ctx,
        Code.BrowserPublicationUnapplied,
        matchId,
        refs,
        'acknowledged; no pending or processed ledger entry in its campaign',
      );
    }
  }
  return { proof: inventory.snapshotProof, counts };
}
