/**
 * The campaign's hiring market on the Solo desk. The offers, prices and dice
 * are those of any campaign (`personnelMarket.ts`); only the days differ,
 * because they pass with an order and not with an Advance Day button.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { personnelMarketProcessor } from '@/lib/campaign/processors/marketProcessors';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { normalizeMarketOffers } from './offerLifecycle';
import { initializePersonnelMarket } from './personnelMarket';

/** Campaigns from before the desk could hire were saved with hiring off. */
function openMarket(campaign: ICampaign): ICampaignWithCommand {
  return normalizeMarketOffers(
    initializePersonnelMarket({
      ...campaign,
      options: {
        ...campaign.options,
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
      },
    }),
  );
}

/** Who can be hired after `days` more days; 0 is today. */
export function soloPersonnelMarket(
  campaign: ICampaign,
  days = 0,
): readonly IPersonnelMarketOffer[] {
  let market = openMarket(campaign);
  for (let index = 1; index <= days; index++) {
    const date = addCampaignDays(campaign.currentDate, index);
    market = personnelMarketProcessor.process(
      { ...market, currentDate: date },
      date,
    ).campaign;
  }
  return market.personnelMarket ?? [];
}
