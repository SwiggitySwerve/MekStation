/**
 * What the player does with prisoners: release, recruit, take a bondsman into
 * service, take a ransom or answer an open matter.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { EVENT_RESPONSES } from '@/lib/campaign/events/prisoner/eventResponses';
import {
  captiveValue,
  homecoming,
  isContractOver,
  withoutCaptives,
} from '@/lib/campaign/prisoners/captives';
import {
  openPrisonerDecision,
  resolvePrisonerDecision,
  responseCost,
} from '@/lib/campaign/prisoners/decisions';
import { isBondsman } from '@/lib/campaign/prisoners/fate';
import { prisonerEntry } from '@/lib/campaign/prisoners/patients';
import { withoutPrisoners } from '@/lib/campaign/prisoners/ransom';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { ICommandActionResult } from './campaignCommandActions';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { applyHostChoice } from './contractBattleActions';
import { useCampaignRosterStore } from './useCampaignRosterStore';

const GONE = 'This prisoner is no longer held.';

const findPrisoner = (campaign: ICampaign, id: string): IPrisoner | undefined =>
  campaign.prisoners?.find((one) => one.id === id);

/**
 * Answers the matter opened on `openedOn` (see resolvePrisonerDecision) and
 * says what happened. Refused once it is closed or another has replaced it.
 */
export function answerPrisonerDecision(
  openedOn: string,
  answerId: string,
): ICommandActionResult & { readonly note?: string } {
  const roster = useCampaignRosterStore.getState();
  let note: string | undefined;
  const result = applyHostChoice((campaign) => {
    const decision = openPrisonerDecision(campaign, roster);
    if (!decision || decision.openedOn !== openedOn)
      return 'This matter is already settled.';
    const response =
      decision.kind === 'event'
        ? EVENT_RESPONSES.get(decision.eventType)?.find(
            ({ id }) => id === answerId,
          )
        : undefined;
    if (response && responseCost(response) > campaign.finances.balance.amount)
      return 'You do not have the money for this.';
    const settled = resolvePrisonerDecision(
      campaign,
      decision,
      answerId,
      campaign.currentDate,
    );
    if (typeof settled === 'string') return settled;
    note = settled.note;
    return settled.campaign;
  });
  return { ...result, note };
}

/** Lets a prisoner go, for nothing. */
export function releasePrisoner(prisonerId: string): ICommandActionResult {
  return applyHostChoice((campaign) =>
    findPrisoner(campaign, prisonerId)
      ? withoutPrisoners(campaign, [prisonerId])
      : GONE,
  );
}

/** Accepts the open ransom offer: the money comes in and they leave. */
export function ransomPrisoner(): ICommandActionResult {
  return applyHostChoice((campaign) => {
    const offer = campaign.prisonerRansomOffer;
    if (!offer) return 'There is no ransom offer.';
    return {
      ...withoutPrisoners(campaign, offer.prisonerIds),
      finances: {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: `prisoner-ransom-${offer.offeredOn}-${offer.prisonerIds[0]}`,
          type: TransactionType.Income,
          amount: new Money(offer.amount),
          date: campaign.currentDate,
          description: `Ransom for ${plural(offer.prisonerIds.length, 'prisoner')}`,
        }),
      },
    };
  });
}

/**
 * Buys back captured people: those in the enemy's open offer at its price, or
 * one whose contract is over at their plain value. The company must have it.
 */
export function ransomCaptives(pilotId?: string): ICommandActionResult {
  const { pilots, applyPilotPatches } = useCampaignRosterStore.getState();
  let home: readonly string[] = [];
  const result = applyHostChoice((campaign) => {
    const captive = campaign.capturedPeople?.find(
      (one) => one.pilotId === pilotId && isContractOver(campaign, one),
    );
    const terms = captive
      ? {
          pilotIds: [captive.pilotId],
          amount: captiveValue([captive.pilotId], pilots),
        }
      : pilotId === undefined && campaign.capturedRansomOffer;
    if (!terms) return 'The enemy makes no such offer.';
    if (terms.amount > campaign.finances.balance.amount)
      return 'You do not have the money for this ransom.';
    home = terms.pilotIds;
    return {
      ...withoutCaptives(campaign, home),
      finances: {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: `captive-ransom-${campaign.currentDate.toISOString().slice(0, 10)}-${home[0]}`,
          type: TransactionType.Expense,
          amount: new Money(terms.amount),
          date: campaign.currentDate,
          description: `Ransom paid for ${home.length} of your people`,
        }),
      },
    };
  });
  if (result.applied) applyPilotPatches(homecoming(home, pilots));
  return result;
}

/**
 * Takes a willing prisoner or a bondsman into the company, for no hiring fee:
 * the same roster entry and pilot record a hire gets, wounds included. A
 * bondsman's entry is marked as one.
 */
export function recruitPrisoner(prisonerId: string): ICommandActionResult {
  let recruit: ICampaignRosterEntry | undefined;
  const result = applyHostChoice((campaign) => {
    const prisoner = findPrisoner(campaign, prisonerId);
    if (!prisoner) return GONE;
    if (
      !prisoner.willingToDefect &&
      !isBondsman(prisoner, campaign.currentDate)
    )
      return `${prisoner.name} is not willing to join.`;
    if (campaign.coopSession)
      return 'Recruiting prisoners is not available in co-op.';
    recruit = prisonerEntry(campaign, prisoner, campaign.currentDate);
    return withoutPrisoners(campaign, [prisonerId]);
  });
  if (result.applied && recruit) {
    useCampaignRosterStore.getState().addPilot(recruit);
    // Gives the recruit a pilot record; a mission launch tries again if it fails.
    void syncCampaignPilotRecords();
  }
  return result;
}
