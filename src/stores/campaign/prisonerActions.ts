/** What the player does with prisoners: release, recruit or take a ransom. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  prisonerExperience,
  prisonerSkills,
  withoutPrisoners,
} from '@/lib/campaign/prisoners/ransom';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { PilotExperienceLevel } from '@/types/pilot';

import type { ICommandActionResult } from './campaignCommandActions';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { applyHostChoice } from './contractBattleActions';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/** The roster counts the levels the hiring market offers. */
const MARKET_LEVELS: Readonly<
  Record<PilotExperienceLevel, MarketExperienceLevel>
> = {
  [PilotExperienceLevel.Green]: MarketExperienceLevel.GREEN,
  [PilotExperienceLevel.Regular]: MarketExperienceLevel.REGULAR,
  [PilotExperienceLevel.Veteran]: MarketExperienceLevel.VETERAN,
  [PilotExperienceLevel.Elite]: MarketExperienceLevel.ELITE,
};

const GONE = 'This prisoner is no longer held.';

const findPrisoner = (campaign: ICampaign, id: string): IPrisoner | undefined =>
  campaign.prisoners?.find((one) => one.id === id);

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
          description: `Ransom for ${offer.prisonerIds.length} prisoner(s)`,
        }),
      },
    };
  });
}

/**
 * Takes a willing prisoner into the company, for no hiring fee: the same
 * roster entry and pilot record a hire gets.
 */
export function recruitPrisoner(prisonerId: string): ICommandActionResult {
  let recruit: IPrisoner | undefined;
  let date = new Date();
  const result = applyHostChoice((campaign) => {
    const prisoner = findPrisoner(campaign, prisonerId);
    if (!prisoner) return GONE;
    if (!prisoner.willingToDefect)
      return `${prisoner.name} is not willing to join.`;
    if (campaign.coopSession)
      return 'Recruiting prisoners is not available in co-op.';
    recruit = prisoner;
    date = campaign.currentDate;
    return withoutPrisoners(campaign, [prisonerId]);
  });
  if (result.applied && recruit) {
    useCampaignRosterStore.getState().addPilot(
      recruitRosterEntry(
        {
          id: recruit.id,
          name: recruit.name,
          role: CampaignPersonnelRole.PILOT,
          skills: prisonerSkills(recruit),
          experienceLevel: MARKET_LEVELS[prisonerExperience(recruit)],
        },
        date,
      ),
    );
    // Gives the recruit a pilot record; a mission launch tries again if it fails.
    void syncCampaignPilotRecords();
  }
  return result;
}
