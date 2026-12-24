/**
 * What one step of Gunnery or Piloting costs a pilot serving in a campaign.
 * The one owner of that price: the Solo desk, the campaign's upgrade buttons
 * and the server that charges for them all ask here.
 */
import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import { isValidSkillValue, MIN_SKILL_VALUE } from '@/constants/PilotConstants';
import { entryAt } from '@/utils/indexed';

import type { SkillTrainingTerms } from './skillTrainingCost';

import { getSkillImprovementCostWithTraits } from './skillCostTraits';

/** The campaign facts that change the price. */
export type CampaignSkillTerms = Pick<ICampaignRosterEntry, 'traits'> &
  Partial<Pick<ICampaignOptions, 'xpCostMultiplier'>> &
  SkillTrainingTerms & {
    /** The campaign's balance, which pays for training in C-bills. */
    readonly funds?: number;
  };

/**
 * XP to lower `rating` by one, or undefined when there is no such step: the
 * rating is already the best, is outside the campaign skill table, or the
 * multiplier is not a usable number. The campaign level is the catalog's base
 * target number minus the rating. Traits apply first, then the campaign's XP
 * cost multiplier; a step never costs less than 1.
 */
export function campaignSkillUpgradeCost(
  skill: keyof IPilotSkills,
  rating: number,
  { traits, xpCostMultiplier = 1 }: CampaignSkillTerms,
): number | undefined {
  const level = entryAt(SKILL_CATALOG, skill).targetNumber - rating;
  if (!isValidSkillValue(rating) || rating === MIN_SKILL_VALUE || level < 0)
    return undefined;
  if (!Number.isFinite(xpCostMultiplier) || xpCostMultiplier < 0)
    return undefined;
  const base = getSkillImprovementCostWithTraits(
    skill,
    level,
    { traits },
    null,
    { xpCostMultiplier },
  );
  const cost = Math.max(1, Math.round(base * xpCostMultiplier));
  return Number.isSafeInteger(cost) ? cost : undefined;
}
