/**
 * Leadership, Strategy and Tactics: who may raise them and what a level costs,
 * the same for all three (MekHQ e7adc2c SkillType.java:2275-2341). Leadership
 * counts in the turnover management modifier (`modifiers/companyModifiers.ts`),
 * Strategy in when a force's reinforcements arrive, and Tactics in whether a
 * force caught on its way gets away (`encounter/missionArrivals.ts`).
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

export const COMMAND_SKILLS = ['leadership', 'strategy', 'tactics'] as const;
export type CommandSkill = (typeof COMMAND_SKILLS)[number];

/** Why this person cannot raise a command skill at all, if they cannot. */
export function commandSkillRefusal(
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
export function commandSkillTraining(
  skill: CommandSkill,
  {
    [skill]: held = 0,
    traits,
  }: CampaignSkillTerms & Partial<Record<CommandSkill, number>>,
  { xpCostMultiplier = 1 }: Pick<CampaignSkillTerms, 'xpCostMultiplier'>,
): { level: number; cost: number } | undefined {
  const level = held + 1;
  const price = skillLevelCost(level);
  if (price === undefined) return undefined;
  const base = level === 1 ? newSkillCost(level) : price;
  const multiplier =
    xpCostMultiplier * calculateTraitMultiplier({ traits }, skill);
  return { level, cost: Math.max(1, Math.round(base * multiplier)) };
}
