/** What the journey to an offer does to the company's cash, before signing. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { Money } from '@/types/campaign/Money';

import { starMap } from '@/lib/starmap/starMap';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';

import type { ICampaignDayStores } from '../campaignDayStores';

import { acceptContract } from '../contractMarket';
import { signedContract } from './contractArrival';
import { journeyPayAtSigning } from './journeyPay';

export interface IOfferJourney {
  /** What the journey costs on departure. */
  readonly price: Money;
  /** What the employer pays at signing, in C-bills. */
  readonly pay: number;
  /**
   * The least cash until the company is there, if it signs and leaves today:
   * after the employer's money, the journey and the bills on the way.
   */
  readonly lowestFunds: Money;
}

/**
 * The journey to an offer made under Real Journey Costs; undefined for any
 * other offer, and when no journey can start today. Needs the star map
 * (loadStarMap).
 */
export function offerJourney(
  campaign: ICampaign,
  offer: IContract,
  stores: ICampaignDayStores,
): IOfferJourney | undefined {
  if (offer.terms?.journeyPay === undefined) return undefined;
  // An offer may name its system instead of giving the map's id.
  const target = starMap().resolveId(offer.systemId);
  if (target === undefined) return undefined;
  const signed = acceptContract(campaign, signedContract(campaign, offer));
  const { status, travelFees, lowestFunds } = buildStarmapTravelPreview(
    signed,
    target,
    stores,
  );
  return status === 'ready' && lowestFunds
    ? {
        price: travelFees,
        pay: journeyPayAtSigning(offer.terms),
        lowestFunds,
      }
    : undefined;
}
