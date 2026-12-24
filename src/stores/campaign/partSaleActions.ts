/** Selling parts from the campaign's stores. */
import {
  partSaleRefusal,
  sellPartsFromCampaign,
} from '@/lib/campaign/markets/partSale';

import type { ICommandActionResult } from './campaignCommandActions';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export function sellParts(
  partId: string,
  quantity: number,
): ICommandActionResult {
  const { campaign, dayAdvanceInFlight, updateCampaign } =
    getCampaignStore().getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const reason = partSaleRefusal(
    campaign,
    partId,
    quantity,
    dayAdvanceInFlight,
  );
  if (reason) return { applied: false, reason };
  updateCampaign(sellPartsFromCampaign(campaign, partId, quantity));
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
