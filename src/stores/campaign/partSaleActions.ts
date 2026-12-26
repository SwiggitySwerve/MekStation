/** Selling parts from the campaign's stores, in a save of its own. */
import {
  partSaleRefusal,
  sellPartsFromCampaign,
} from '@/lib/campaign/markets/partSale';

import type { ICommandActionResult } from './campaignCommandActions';

import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Paid once; a sale the server refuses is taken back. */
export async function sellParts(
  partId: string,
  quantity: number,
): Promise<ICommandActionResult> {
  const refusalNow = (): string | undefined => {
    const { campaign, dayAdvanceInFlight } = getCampaignStore().getState();
    return campaign
      ? partSaleRefusal(campaign, partId, quantity, dayAdvanceInFlight)
      : 'No campaign loaded';
  };
  const reason = refusalNow() ?? (await saveBeforeTrade()) ?? refusalNow();
  const { campaign, commitRosterChange } = getCampaignStore().getState();
  if (reason || !campaign) return { applied: false, reason };
  const sold = await commitRosterChange(campaign, (roster) => roster, {
    forces: campaign.forces,
    ...sellPartsFromCampaign(campaign, partId, quantity),
  });
  return sold.committed
    ? { applied: true }
    : { applied: false, reason: sold.reason };
}
