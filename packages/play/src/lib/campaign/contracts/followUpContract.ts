/**
 * The follow-up a successful contract can lead to (decided on 24 December
 * 2026; MekHQ has only story arcs written by hand). Rules: contracts/RULES.md,
 * "Follow-up".
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { Money } from '@/types/campaign/Money';
import { hashState } from '@/utils/events/hashUtils';

import type { IDayEvent } from '../dayPipeline';
import type { RandomFn } from './contractRandomHelpers';

import { getContractNegotiationModifier } from '../markets/marketStandingIntegration';
import { createKeyedRandom } from '../utils/campaignRng';
import {
  calculateContractLength,
  contractLengthToDays,
} from './contractLength';
import {
  buildContractRecord,
  buildOutcomePaymentTerms,
} from './contractPayment';
import { withContractPayOptions } from './contractPayOptions';
import {
  generateContractName,
  generateRandomDuration,
  generateRandomSalvagePercent,
  selectFollowupContractType,
} from './contractSelection';
import { fixedEnemy } from './contractSides';
import { contractFieldsFromTerms, rollContractTerms } from './contractTerms';
import { hasRealJourneys } from './journeyOption';

const FOLLOW_UP_ODDS = 0.5;
const FOLLOW_UP_PAY = 1.1;
const MS_PER_DAY = 86_400_000;

/** The days the contract was signed for; an early end does not shorten them. */
function signedDays(contract: IContract): number | undefined {
  const days =
    contract.lifecycle?.termDays ??
    (Date.parse(contract.endDate ?? '') -
      Date.parse(contract.startDate ?? '')) /
      MS_PER_DAY;
  return days > 0 ? days : undefined;
}

/**
 * Half the time, what the employer of `completed` offers next: other work in
 * the same system, against the same enemy unless the work decides whom it is
 * against. The pay for each day is 10% more; a contract without dates has no
 * daily pay, so its whole pay is raised. Needs no star map, because a battle
 * can end a contract where none is loaded.
 */
export function generateFollowupContract(
  campaign: ICampaign,
  completed: IContract,
  random: RandomFn,
): IContract | null {
  if (random() >= FOLLOW_UP_ODDS) return null;

  const { employerId: employer, systemId: system } = completed;
  const madeOn = campaign.currentDate.toISOString();
  const enemyRoll = random();
  const { typeName, atbType } = selectFollowupContractType(completed, random);
  const durationDays = atbType
    ? contractLengthToDays(
        calculateContractLength(
          atbType,
          random,
          campaign.options.variableContractLength,
        ),
      )
    : generateRandomDuration(random);
  const pay = new Money(
    Math.round(
      completed.paymentTerms.basePayment.amount *
        FOLLOW_UP_PAY *
        (durationDays / (signedDays(completed) ?? durationDays)),
    ),
  );
  const terms = atbType
    ? contractFieldsFromTerms(
        withContractPayOptions(
          // The pay it builds on already has the campaign's multiplier.
          { ...campaign.options, contractBasePayMultiplier: 1 },
          rollContractTerms(
            atbType,
            pay,
            getContractNegotiationModifier(campaign, employer),
            random,
            campaign.options.useNonNegotiableTerms,
          ),
        ),
      )
    : {
        paymentTerms: buildOutcomePaymentTerms(
          pay,
          generateRandomSalvagePercent(random),
        ),
      };
  return {
    ...buildContractRecord({
      id: `contract-${hashState(['follow-up', campaign.id, completed.id]).slice(0, 32)}`,
      name: generateContractName(typeName, employer),
      system,
      employer,
      target:
        (atbType && fixedEnemy(atbType, employer, enemyRoll)) ??
        completed.targetId,
      paymentTerms: terms.paymentTerms,
      startDate: campaign.currentDate,
      durationDays,
    }),
    ...terms,
    // The work is where the company already is, so no employer pays a journey.
    ...('terms' in terms &&
      hasRealJourneys(campaign.options) && {
        terms: { ...terms.terms, journeyPay: 0 },
      }),
    ...(atbType && { atbContractType: atbType }),
    followUpOf: completed.id,
    // Also against another enemy: rating one needs the star map.
    ...(completed.enemySkill !== undefined && {
      enemySkill: completed.enemySkill,
    }),
    ...(completed.enemyEquipment !== undefined && {
      enemyEquipment: completed.enemyEquipment,
    }),
    // The campaign's date: a battle planned twice gives the same offer.
    createdAt: madeOn,
    updatedAt: madeOn,
  };
}

/**
 * Puts the follow-up of a contract that has just ended on the market. Every
 * path that ends a contract calls this. The dice belong to the contract, so
 * every device rolls the same and no other roll moves. Nothing comes of a
 * contract that was not a success, or while the campaign's market is off.
 */
export function offerFollowUp<T extends ICampaign>(
  campaign: T,
  ended: IContract,
): { readonly campaign: T; readonly events: readonly IDayEvent[] } {
  const none = { campaign, events: [] };
  if (
    ended.status !== MissionStatus.SUCCESS ||
    campaign.options.contractMarketMethod === 'none'
  )
    return none;
  const offer = generateFollowupContract(
    campaign,
    ended,
    createKeyedRandom(campaign, `follow-up:${ended.id}`),
  );
  const { contractMarket: market }: ICampaignWithCommand = campaign;
  if (
    !offer ||
    campaign.missions.has(offer.id) ||
    market?.offers.some(({ id }) => id === offer.id)
  )
    return none;
  return {
    campaign: {
      ...campaign,
      contractMarket: {
        ...market,
        offers: [offer, ...(market?.offers ?? [])],
        declinedOfferIds: market?.declinedOfferIds ?? [],
      },
    },
    events: [
      {
        type: 'contract_follow_up',
        description: `${offer.employerId} offers a follow-up contract: "${offer.name}", at 10% more pay a month`,
        severity: 'info',
        data: { contractId: ended.id, offerId: offer.id },
      },
    ],
  };
}

/**
 * The follow-ups that outlast the market's refresh on `date`: those made since
 * the refresh before it and not declined. They start with the new month's
 * offers, so the next refresh takes them away.
 */
export function followUpsToKeep(
  { contractMarket: market }: ICampaignWithCommand,
  date: Date,
): readonly IContract[] {
  const lastRefresh = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() - 1,
    2,
  );
  return (market?.offers ?? []).flatMap((offer) => {
    const start = Date.parse(offer.startDate ?? '');
    if (
      !offer.followUpOf ||
      market?.declinedOfferIds.includes(offer.id) ||
      !(start >= lastRefresh)
    )
      return [];
    const later = date.getTime() - start;
    return [
      {
        ...offer,
        startDate: date.toISOString(),
        endDate: new Date(
          Date.parse(offer.endDate ?? '') + later,
        ).toISOString(),
      },
    ];
  });
}
