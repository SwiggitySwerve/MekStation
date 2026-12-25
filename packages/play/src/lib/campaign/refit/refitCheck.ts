/**
 * The technician's roll at the end of a refit, as MekHQ makes it at e7adc2c6f
 * (Campaign.java:2758-2835): two dice against the skill plus the difficulty,
 * where a two always fails. A failed roll starts the work over
 * (Refit.java:2851-2870), and the second time it succeeds without a roll.
 *
 * A campaign here has no repair site, so none counts: MekHQ's basic facility
 * adds nothing either (Unit.java:1577-1586). The best technician on duty rolls,
 * or the workshop itself when none is hired.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { RefitClass } from '@/types/campaign/Refit';
import { campaignUnitQuirks, hasQuirk } from '@/utils/gameplay/quirkModifiers';

import { eraCheckModifier } from '../maintenance/eraModifier';
import { twoDice } from '../maintenance/maintenanceCheck';
import { bestTechnicianTarget } from '../maintenance/technicians';

/** Refit.java:2790-2801. */
const DIFFICULTY: Partial<Readonly<Record<RefitClass, number>>> = {
  [RefitClass.Omni]: -2,
  [RefitClass.A]: 2,
  [RefitClass.B]: 3,
  [RefitClass.C]: 3,
  [RefitClass.D]: 4,
  [RefitClass.E]: 4,
  [RefitClass.F]: 5,
};

/** What an order records; the classes of older saves have none. */
export const refitDifficulty = (refitClass: RefitClass): number | undefined =>
  DIFFICULTY[refitClass];

/**
 * What two dice must reach, with the unit's upkeep quirks (Refit.java:2812-2816)
 * and the faction's era modifier (Campaign.java:4667-4669).
 */
export function refitTarget(
  campaign: Pick<
    ICampaign,
    'options' | 'unitMaxStates' | 'campaignType' | 'factionId' | 'currentDate'
  >,
  roster: readonly ICampaignRosterEntry[],
  unitId: string,
  difficulty: number,
): number {
  const quirks = campaignUnitQuirks(
    campaign.options,
    campaign.unitMaxStates?.[unitId]?.maintenanceQuirks,
  );
  const quirk = hasQuirk(quirks, 'easy_maintain')
    ? -1
    : hasQuirk(quirks, 'difficult_maintain')
      ? 1
      : 0;
  return (
    bestTechnicianTarget(roster) +
    difficulty +
    quirk +
    eraCheckModifier(campaign, campaign.currentDate)
  );
}

export function rollRefitCheck(
  target: number,
  random: () => number,
): { readonly roll: number; readonly passed: boolean } {
  const roll = twoDice(random);
  return { roll, passed: roll > 2 && roll >= target };
}
