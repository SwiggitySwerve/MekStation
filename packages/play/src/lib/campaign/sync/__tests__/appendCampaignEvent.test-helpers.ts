import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

let commands = 0;

/** Commits one event as a command of its own; throws when the store refuses it. */
export async function appendCampaignEvent(
  store: Pick<ICampaignEventStore, 'appendCommandBatch'>,
  campaignId: string,
  event: ICampaignEvent,
): Promise<void> {
  commands += 1;
  const { kind } = await store.appendCommandBatch(campaignId, {
    commandId: `test-append-${commands}`,
    events: [event],
    expectedPostStateDigest: 'test-digest',
  });
  if (kind !== 'committed') throw new Error(`Append refused: ${kind}`);
}
