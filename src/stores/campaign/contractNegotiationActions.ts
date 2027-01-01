/** What the player does about an offer's terms before signing it. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  IContractTerms,
  IContractTermSteps,
} from '@/types/campaign/contracts/contractTerms';

import {
  askForException,
  bargainRefusal,
  bestNegotiator,
  contractFieldsFromTerms,
  exceptionRefusal,
  freeRaises,
  haggle,
  haggleRefusal,
} from '@/lib/campaign/contracts/contractTerms';
import {
  contractOfferRefusal,
  coopMarketActionRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { companyReputation } from '@/lib/campaign/reputation/companyReputation';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';

import type { MaybePromise } from './useCampaignStore.types';

import { usePilotStore } from '../usePilotStore';
import {
  applyCampaignMutation,
  type ICommandActionResult,
  onceSaved,
} from './campaignCommandActions';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** The administrator who bargains for the company. */
export function companyNegotiator(
  campaignId: string,
): ICampaignRosterEntry | undefined {
  const roster = useCampaignRosterStore.getState();
  return roster.campaignId === campaignId
    ? bestNegotiator(roster.pilots)
    : undefined;
}

/** The raises the company's reputation pays for today. */
function freeRaisesNow(campaign: ICampaignWithCommand): number {
  const roster = useCampaignRosterStore.getState();
  return freeRaises(
    campaign.options,
    companyReputation(
      campaign,
      roster.campaignId === campaign.id ? roster.pilots : [],
      buildPilotLookup(usePilotStore.getState().pilots),
    ).score,
  );
}

/** Changes an offer's terms. A co-op campaign answers once that is saved. */
function changeTerms(
  offerId: string,
  change: (
    terms: IContractTerms,
    employerId: string,
    campaign: ICampaignWithCommand,
  ) => IContractTerms | string,
): MaybePromise<ICommandActionResult> {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };
  const saving = applyCampaignMutation((campaign) => {
    const market = campaign.contractMarket;
    const offer = market?.offers.find(({ id }) => id === offerId);
    const next =
      coopMarketActionRefusal(
        campaign,
        getCampaignStore().getState().dayAdvanceInFlight,
      ) ??
      contractOfferRefusal(campaign, offerId) ??
      (offer?.terms
        ? change(offer.terms, offer.employerId, campaign)
        : 'This offer was made before terms could be negotiated.');
    if (typeof next === 'string' || !market) {
      result = { applied: false, reason: String(next) };
      return null;
    }
    result = { applied: true };
    return {
      contractMarket: {
        ...market,
        offers: market.offers.map((one) =>
          one.id === offerId
            ? { ...one, ...contractFieldsFromTerms(next) }
            : one,
        ),
      },
    } as Partial<ICampaignWithCommand>;
  });
  return onceSaved(saving, result);
}

/** Settles an offer on these terms, if the employer allows them. */
export const agreeContractTerms = (
  offerId: string,
  agreed: IContractTermSteps,
): MaybePromise<ICommandActionResult> =>
  changeTerms(
    offerId,
    (terms, _employerId, campaign) =>
      bargainRefusal(terms, agreed, freeRaisesNow(campaign)) ?? {
        ...terms,
        agreed,
      },
  );

/**
 * Haggles once over an offer, for better terms or for fewer locked ones. The
 * roll belongs to the campaign and the offer, so loading an older save and
 * trying again gives the same answer.
 */
const attempt = (
  offerId: string,
  refusalOf: typeof haggleRefusal,
  play: typeof haggle,
): MaybePromise<ICommandActionResult> =>
  changeTerms(offerId, (terms, employerId, campaign) => {
    const negotiator = companyNegotiator(campaign.id);
    const refusal = refusalOf(terms, negotiator);
    if (refusal || !negotiator) return refusal ?? '';
    return play(
      terms,
      employerId,
      negotiator,
      createKeyedRandom(campaign, `haggle:${offerId}`),
    );
  });

export const haggleOverOffer = (
  offerId: string,
): MaybePromise<ICommandActionResult> =>
  attempt(offerId, haggleRefusal, haggle);

export const askOfferException = (
  offerId: string,
): MaybePromise<ICommandActionResult> =>
  attempt(offerId, exceptionRefusal, askForException);
