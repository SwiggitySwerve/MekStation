import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { campaignDayFor } from './campaignDayActivity';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Note what the player just did in the campaign's log, on today's date. */
export function logAction(
  entry: Pick<IActivityLogEntry, 'id' | 'category' | 'message' | 'payload'>,
): void {
  const { campaign, appendActivityLogEntry } = getCampaignStore().getState();
  if (!campaign) return;
  appendActivityLogEntry({
    ...entry,
    campaignId: campaign.id,
    timestamp: new Date().toISOString(),
    campaignDay: campaignDayFor(campaign),
  } as IActivityLogEntry);
}
