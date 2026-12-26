/**
 * What the player decides about captured people on either side: pay or take a
 * ransom, release or recruit. Each gives the changed campaign fields, or says
 * why it is refused. The stores and the Solo server save them.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import {
  captiveValue,
  isContractOver,
  openCaptiveOffer,
  withoutCaptives,
} from './captives';
import { isBondsman } from './fate';
import { prisonerEntry } from './patients';
import { withoutPrisoners } from './ransom';

const GONE = 'This prisoner is no longer held.';

const findPrisoner = (campaign: ICampaign, id: string): IPrisoner | undefined =>
  campaign.prisoners?.find((one) => one.id === id);

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** Starts the id of the payment of the enemy's open offer on this day. */
export const captiveRansomPrefix = (date: Date): string =>
  `captive-ransom-${dayOf(date)}-`;

/** The id of the payment for one person bought back on this day. */
export const buyBackPaymentId = (date: Date, pilotId: string): string =>
  `captive-buy-back-${dayOf(date)}-${pilotId}`;

/** Starts the id of the payment for the offer that arrived on this day. */
export const prisonerRansomPrefix = (offeredOn: string): string =>
  `prisoner-ransom-${offeredOn}-`;

/** Lets a prisoner go, for nothing. */
export function releasedPrisoner(
  campaign: ICampaign,
  prisonerId: string,
): Partial<ICampaign> | string {
  return findPrisoner(campaign, prisonerId)
    ? withoutPrisoners(campaign, [prisonerId])
    : GONE;
}

/** Accepts the open ransom offer: the money comes in and they leave. */
export function ransomedPrisoners(
  campaign: ICampaign,
): Pick<ICampaign, 'finances' | 'prisoners' | 'prisonerRansomOffer'> | string {
  const offer = campaign.prisonerRansomOffer;
  if (!offer) return 'There is no ransom offer.';
  return {
    ...withoutPrisoners(campaign, offer.prisonerIds),
    finances: {
      ...campaign.finances,
      ...recordTransaction(campaign.finances, {
        id: `${prisonerRansomPrefix(offer.offeredOn)}${offer.prisonerIds[0]}`,
        type: TransactionType.Income,
        amount: new Money(offer.amount),
        date: campaign.currentDate,
        description: `Ransom for ${plural(offer.prisonerIds.length, 'prisoner')}`,
      }),
    },
  };
}

/**
 * Buys back captured people: those in the enemy's open offer at its price, or
 * one whose contract is over at their plain value. The company must have it.
 * `home` names who comes back; the caller gives them `homecoming`.
 */
export function boughtBackPeople(
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
  pilotId?: string,
):
  | {
      readonly campaign: Pick<
        ICampaign,
        'finances' | 'capturedPeople' | 'capturedRansomOffer'
      >;
      readonly home: readonly string[];
    }
  | string {
  const captive = campaign.capturedPeople?.find(
    (one) => one.pilotId === pilotId && isContractOver(campaign, one),
  );
  const terms = captive
    ? {
        pilotIds: [captive.pilotId],
        amount: captiveValue([captive.pilotId], roster),
      }
    : pilotId === undefined && openCaptiveOffer(campaign);
  if (!terms) return 'The enemy makes no such offer.';
  if (terms.amount > campaign.finances.balance.amount)
    return 'You do not have the money for this ransom.';
  const home = terms.pilotIds;
  return {
    home,
    campaign: {
      ...withoutCaptives(campaign, home),
      finances: {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: captive
            ? buyBackPaymentId(campaign.currentDate, captive.pilotId)
            : `${captiveRansomPrefix(campaign.currentDate)}${home[0]}`,
          type: TransactionType.Expense,
          amount: new Money(terms.amount),
          date: campaign.currentDate,
          description: `Ransom paid for ${home.length} of your people`,
        }),
      },
    },
  };
}

/**
 * Takes a willing prisoner or a bondsman into the company, for no hiring fee:
 * the roster entry a hire gets, wounds included. A bondsman's entry is marked
 * as one.
 */
export function recruitedPrisoner(
  campaign: ICampaign,
  prisonerId: string,
):
  | {
      readonly campaign: Pick<ICampaign, 'prisoners' | 'prisonerRansomOffer'>;
      readonly recruit: ICampaignRosterEntry;
    }
  | string {
  const prisoner = findPrisoner(campaign, prisonerId);
  if (!prisoner) return GONE;
  if (!prisoner.willingToDefect && !isBondsman(prisoner, campaign.currentDate))
    return `${prisoner.name} is not willing to join.`;
  if (campaign.coopSession)
    return 'Recruiting prisoners is not available in co-op.';
  return {
    recruit: prisonerEntry(campaign, prisoner, campaign.currentDate),
    campaign: withoutPrisoners(campaign, [prisonerId]),
  };
}
