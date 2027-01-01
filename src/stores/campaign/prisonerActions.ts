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
import type { MaybePromise } from './useCampaignStore.types';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { saveHostChoice } from './contractBattleActions';
import { hostChoiceRefusal } from './hostChoiceRefusal';
import { isPromiseLike } from './maybePromise';
import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

type PrisonerAnswer = ICommandActionResult & { readonly note?: string };

/**
 * Answers the matter opened on `openedOn` (see resolvePrisonerDecision) and
 * says what happened, if it did. Refused once it is closed or another has
 * replaced it.
 */
export function answerPrisonerDecision(
  openedOn: string,
  answerId: string,
): MaybePromise<PrisonerAnswer> {
  const roster = useCampaignRosterStore.getState();
  let note: string | undefined;
  const answer = saveHostChoice((campaign) => {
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
  const withNote = (result: ICommandActionResult): PrisonerAnswer =>
    result.applied ? { ...result, note } : result;
  return isPromiseLike(answer) ? answer.then(withNote) : withNote(answer);
}

/** Lets a prisoner go, for nothing. */
export function releasePrisoner(
  prisonerId: string,
): MaybePromise<ICommandActionResult> {
  return saveHostChoice((campaign) => releasedPrisoner(campaign, prisonerId));
}

/** Accepts the open ransom offer: the money comes in and they leave. */
export function ransomPrisoner(): MaybePromise<ICommandActionResult> {
  return saveHostChoice(ransomedPrisoners);
}

/**
 * Buys back those in the enemy's open offer, or one whose contract is over. In
 * co-op the money and the people are one save, or neither changes.
 */
export function ransomCaptives(
  pilotId?: string,
): MaybePromise<ICommandActionResult> {
  if (getCampaignStore().getState().campaign?.coopSession)
    return ransomInOneSave(pilotId);
  const { pilots, applyPilotPatches } = useCampaignRosterStore.getState();
  let home: readonly string[] = [];
  const result = saveHostChoice((campaign) => {
    const bought = boughtBackPeople(campaign, pilots, pilotId);
    if (typeof bought === 'string') return bought;
    home = bought.home;
    return bought.campaign;
  });
  // Solo saves both later, together. A refusal leaves `home` empty.
  applyPilotPatches(homecoming(home, pilots));
  return result;
}

async function ransomInOneSave(
  pilotId: string | undefined,
): Promise<ICommandActionResult> {
  /** What is bought from the campaign and people as they are now. */
  const buy = () => {
    const { campaign, commitRosterChange } = getCampaignStore().getState();
    if (!campaign) return 'No campaign loaded';
    const refusal = hostChoiceRefusal(campaign);
    if (refusal) return refusal;
    const { pilots } = useCampaignRosterStore.getState();
    const bought = boughtBackPeople(campaign, pilots, pilotId);
    if (typeof bought === 'string') return bought;
    return () =>
      commitRosterChange(
        campaign,
        (roster) => {
          const patches = homecoming(bought.home, roster.pilots);
          return {
            ...roster,
            pilots: roster.pilots.map((entry) => ({
              ...entry,
              ...patches.get(entry.pilotId),
            })),
          };
        },
        { forces: campaign.forces, ...bought.campaign },
      );
  };
  const asked = buy();
  if (typeof asked === 'string') return { applied: false, reason: asked };
  const unsaved = await saveBeforeTrade();
  const commit = unsaved ?? buy();
  if (typeof commit === 'string') return { applied: false, reason: commit };
  const { committed, reason } = await commit();
  return committed ? { applied: true } : { applied: false, reason };
}

/**
 * Takes a willing prisoner or a bondsman into the company, with a pilot record.
 * Co-op refuses it (`recruitedPrisoner`), so there is no save to wait for: Solo
 * saves the campaign and the recruit later, together.
 */
export function recruitPrisoner(
  prisonerId: string,
): MaybePromise<ICommandActionResult> {
  let recruit: ICampaignRosterEntry | undefined;
  const result = saveHostChoice((campaign) => {
    const joined = recruitedPrisoner(campaign, prisonerId);
    if (typeof joined === 'string') return joined;
    recruit = joined.recruit;
    return joined.campaign;
  });
  if (recruit) {
    useCampaignRosterStore.getState().addPilot(recruit);
    // Gives the recruit a pilot record; a mission launch tries again if it fails.
    void syncCampaignPilotRecords();
  }
  return result;
}
