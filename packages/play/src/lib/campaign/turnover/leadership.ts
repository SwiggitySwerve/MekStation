/**
 * The Leadership skill: who may raise it and what a level costs. Its only
 * effect here is the turnover management modifier
 * (`modifiers/companyModifiers.ts`).
 */
import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';
import { calculateTraitMultiplier } from '@/lib/campaign/progression/skillCostTraits';
import {
  newSkillCost,
  skillLevelCost,
} from '@/lib/campaign/progression/skillLevelCosts';

import { professionOf } from './modifiers/companyModifiers';

/** Why this person cannot raise Leadership at all, if they cannot. */
export function leadershipRefusal(
  entry: ICampaignRosterEntry,
): string | undefined {
  if (!isRosterPilotSalaryEligible(entry)) return 'They no longer serve here.';
  return entry.isBondsman || !professionOf(entry.primaryRole)
    ? 'They have nobody to lead.'
    : undefined;
}

/**
 * The next level and its price in experience, with their traits and the
 * campaign's cost multiplier; undefined at level 10. Level 1 includes the
 * price of learning the skill at level 0.
 */
export function leadershipTraining(
  { leadership = 0, traits }: CampaignSkillTerms & { leadership?: number },
  { xpCostMultiplier = 1 }: Pick<CampaignSkillTerms, 'xpCostMultiplier'>,
): { level: number; cost: number } | undefined {
  const level = leadership + 1;
  const price = skillLevelCost(level);
  if (price === undefined) return undefined;
  const base = level === 1 ? newSkillCost(level) : price;
  const multiplier =
    xpCostMultiplier * calculateTraitMultiplier({ traits }, null, 'leadership');
  return { level, cost: Math.max(1, Math.round(base * multiplier)) };
}
