import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

let commands = 0;

/**
 * Commits one event as a command of its own; throws when the store refuses it.
 * A live host that finds the event takes it only with its real state digest.
 */
export async function appendCampaignEvent(
  store: Pick<ICampaignEventStore, 'appendCommandBatch'>,
  campaignId: string,
  event: ICampaignEvent,
  expectedPostStateDigest = 'test-digest',
): Promise<void> {
  commands += 1;
  const { kind } = await store.appendCommandBatch(campaignId, {
    commandId: `test-append-${commands}`,
    events: [event],
    expectedPostStateDigest,
  });
  if (kind !== 'committed') throw new Error(`Append refused: ${kind}`);
}
