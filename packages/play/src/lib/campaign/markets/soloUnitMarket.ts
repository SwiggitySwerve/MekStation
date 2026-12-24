/**
 * The campaign's unit market on the Solo desk. The offers, prices and dice are
 * those of any campaign (`unitMarket.ts`); only the days differ, because they
 * pass with an order and not with an Advance Day button. The offers are saved,
 * so looking at the desk rolls nothing. A campaign saved with the market off
 * keeps it off.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  IUnitDelivery,
  IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { unitMarketProcessor } from '@/lib/campaign/processors/marketProcessors';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';

import { soloPersonnelMarket } from './soloPersonnelMarket';
import { dueUnitDeliveries } from './unitDelivery';
import { generateUnitOffers } from './unitMarket';

/** A new company's first offers: the roll a first of the month makes, today. */
export function openSoloUnitMarket(campaign: ICampaign): ICampaign {
  const method = campaign.options.unitMarketMethod;
  if (!method || method === 'none') return campaign;
  return {
    ...campaign,
    unitMarket: generateUnitOffers(
      campaign,
      createDailyRandom(campaign, campaign.currentDate, 'unit-market'),
    ),
  } as ICampaignWithCommand;
}

/** Both markets after `days` more days, as the body keeps them. */
export function soloMarketsAfter(
  campaign: ICampaign,
  days: number,
): Pick<ICampaignWithCommand, 'unitMarket' | 'personnelMarket'> {
  const unitMarket = soloUnitMarket(campaign, days);
  return {
    ...(unitMarket && { unitMarket }),
    personnelMarket: soloPersonnelMarket(campaign, days),
  };
}

/** The offers after `days` more days; undefined for a campaign without any. */
function soloUnitMarket(
  campaign: ICampaign,
  days: number,
): readonly IUnitMarketOffer[] | undefined {
  let market: ICampaignWithCommand = campaign;
  for (let index = 1; index <= days; index++) {
    const date = addCampaignDays(campaign.currentDate, index);
    market = unitMarketProcessor.process(
      { ...market, currentDate: date },
      date,
    ).campaign;
  }
  return market.unitMarket;
}

/** How many days of orders bring each unit on its way; at least one. */
export function daysToDeliveries(
  campaign: ICampaignWithCommand,
): readonly number[] {
  const today = Date.parse(campaign.currentDate.toISOString().slice(0, 10));
  return (campaign.unitDeliveries ?? []).map(({ arrivesOn }) =>
    Math.max(1, Math.round((Date.parse(arrivesOn) - today) / 86_400_000)),
  );
}

/** What a quote says about a unit that joins during its days. */
export const arrivalLine = ({ unitName, arrivesOn }: IUnitDelivery): string =>
  `${unitName} arrives on ${arrivesOn}.`;

/** The units on their way that have joined by `date`. */
export function arrivalsBy(
  campaign: ICampaign,
  date: Date,
): readonly IUnitDelivery[] {
  return dueUnitDeliveries({ ...campaign, currentDate: date });
}
