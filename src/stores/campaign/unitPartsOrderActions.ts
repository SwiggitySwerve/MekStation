import { partAvailability } from '@/lib/campaign/acquisition/partTechnology';
import { unitPartsOrder } from '@/lib/campaign/acquisition/unitPartsOrder';
import { orderPriceRefusal } from '@/lib/campaign/repair/orderPayment';
import { UNRATED_PART_AVAILABILITY } from '@/types/campaign/acquisition/acquisitionTypes';

import {
  addAcquisitionRequest,
  type ICommandActionResult,
} from './campaignCommandActions';
import { saveTrade } from './saveTrade';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Order everything the unit's repairs lack, in one save. The money has to
 * cover all of it. An order refused on the way takes the earlier ones back.
 */
export async function orderUnitParts(
  unitId: string,
): Promise<ICommandActionResult> {
  return saveTrade(() => {
    const { campaign } = getCampaignStore().getState();
    if (!campaign) return { applied: false, reason: 'No campaign loaded' };
    const { parts, price } = unitPartsOrder(campaign, unitId);
    const refusal = parts.length
      ? orderPriceRefusal(campaign, price)
      : 'This unit has no missing part to order.';
    if (refusal) return { applied: false, reason: refusal };
    const year = campaign.currentDate.getUTCFullYear();
    for (const need of parts) {
      const { applied, reason } = addAcquisitionRequest({
        ...need,
        availability:
          partAvailability(campaign, need.partId, year) ??
          UNRATED_PART_AVAILABILITY,
      });
      // `saveTrade` puts the campaign back.
      if (!applied) throw new Error(reason ?? 'The order was refused.');
    }
    return { applied: true };
  });
}
