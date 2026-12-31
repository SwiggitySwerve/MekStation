import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignDayFor } from './campaignDayActivity';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** A save may finish on another campaign or day. Keep the one that acted. */
export function logAction({
  campaign,
  ...entry
}: Pick<IActivityLogEntry, 'id' | 'category' | 'message' | 'payload'> & {
  readonly campaign: ICampaign;
}): void {
  getCampaignStore()
    .getState()
    .appendActivityLogEntry({
      ...entry,
      campaignId: campaign.id,
      campaignDate: campaign.currentDate.toISOString().slice(0, 10),
      timestamp: new Date().toISOString(),
      campaignDay: campaignDayFor(campaign),
    } as IActivityLogEntry);
}
