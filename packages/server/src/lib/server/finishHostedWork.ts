import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';

/**
 * Resolves when no hosted battle or campaign has an order under way. The
 * battles go first, because an order that ends one also writes to its campaign.
 */
export async function finishHostedWork(): Promise<void> {
  // Lets an order that a socket has just handed over join its battle's queue.
  await new Promise((resolve) => setImmediate(resolve));
  await getMatchHostRegistry().whenIdle();
  await getCampaignHostRegistry().whenIdle();
}
