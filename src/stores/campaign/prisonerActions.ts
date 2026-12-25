/**
 * What the player does with prisoners: release, recruit, take a bondsman into
 * service, take a ransom or answer an open matter.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { EVENT_RESPONSES } from '@/lib/campaign/events/prisoner/eventResponses';
import { homecoming } from '@/lib/campaign/prisoners/captives';
import {
  boughtBackPeople,
  ransomedPrisoners,
  recruitedPrisoner,
  releasedPrisoner,
} from '@/lib/campaign/prisoners/choices';
import {
  openPrisonerDecision,
  resolvePrisonerDecision,
  responseCost,
} from '@/lib/campaign/prisoners/decisions';

import type { ICommandActionResult } from './campaignCommandActions';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { applyHostChoice } from './contractBattleActions';
import { useCampaignRosterStore } from './useCampaignRosterStore';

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
  return applyHostChoice((campaign) => releasedPrisoner(campaign, prisonerId));
}

/** Accepts the open ransom offer: the money comes in and they leave. */
export function ransomPrisoner(): ICommandActionResult {
  return applyHostChoice(ransomedPrisoners);
}

/** Buys back those in the enemy's open offer, or one whose contract is over. */
export function ransomCaptives(pilotId?: string): ICommandActionResult {
  const { pilots, applyPilotPatches } = useCampaignRosterStore.getState();
  let home: readonly string[] = [];
  const result = applyHostChoice((campaign) => {
    const bought = boughtBackPeople(campaign, pilots, pilotId);
    if (typeof bought === 'string') return bought;
    home = bought.home;
    return bought.campaign;
  });
  if (result.applied) applyPilotPatches(homecoming(home, pilots));
  return result;
}

/** Takes a willing prisoner or a bondsman into the company, with a pilot record. */
export function recruitPrisoner(prisonerId: string): ICommandActionResult {
  let recruit: ICampaignRosterEntry | undefined;
  const result = applyHostChoice((campaign) => {
    const joined = recruitedPrisoner(campaign, prisonerId);
    if (typeof joined === 'string') return joined;
    recruit = joined.recruit;
    return joined.campaign;
  });
  if (result.applied && recruit) {
    useCampaignRosterStore.getState().addPilot(recruit);
    // Gives the recruit a pilot record; a mission launch tries again if it fails.
    void syncCampaignPilotRecords();
  }
  return result;
}
