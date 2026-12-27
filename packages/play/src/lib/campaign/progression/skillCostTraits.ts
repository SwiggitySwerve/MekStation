/**
 * Skill Cost Trait Modifiers
 *
 * Implements trait-based cost modifiers for skill improvement.
 *
 * @module campaign/progression/skillCostTraits
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ISkillType } from '@/types/campaign/skills/ISkillType';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import { itemAt } from '@/utils/indexed';

/**
 * Tech skill IDs that are affected by Gremlins and Tech Empathy traits.
 *
 * These skills represent technical maintenance and repair work.
 * Only these skills are affected by tech-specific trait modifiers.
 */
const TECH_SKILL_IDS = new Set([
  'tech-mech',
  'tech-aero',
  'tech-mechanic',
  'tech-ba',
  'tech-vessel',
  'astech',
]);

/**
 * Determines if a skill type is a tech skill.
 *
 * Tech skills are affected by Gremlins (+10% cost) and Tech Empathy (-10% cost) traits.
 * Non-tech skills ignore these modifiers.
 *
 * @param skillType - The skill type to check
 * @returns true if the skill is a tech skill, false otherwise
 *
 * @example
 * const techMech = SKILL_CATALOG['tech-mech'];
 * isTechSkill(techMech); // true
 *
 * const gunnery = SKILL_CATALOG['gunnery'];
 * isTechSkill(gunnery); // false
 */
export function isTechSkill(skillType: ISkillType): boolean {
  return TECH_SKILL_IDS.has(skillType.id);
}

/**
 * Calculates the trait multiplier for skill improvement costs.
 *
 * Each applicable trait adds to or takes from 1:
 * - Slow Learner: +0.2
 * - Fast Learner: -0.2
 * - Gremlins: +0.1, tech skills only
 * - Tech Empathy: -0.1, tech skills only
 *
 * @param entry - The roster entry whose traits to evaluate
 * @param skillId - The skill ID to check (used to determine if tech skill)
 * @returns The trait multiplier (1.0 = no modifier)
 */
export function calculateTraitMultiplier(
  entry: Pick<ICampaignRosterEntry, 'traits'>,
  skillId: string,
): number {
  let multiplier = 1.0;

  // Slow Learner: +20% cost
  if (entry.traits?.slowLearner) {
    multiplier += 0.2;
  }

  // Fast Learner: -20% cost
  if (entry.traits?.fastLearner) {
    multiplier -= 0.2;
  }

  // Tech skill modifiers (only for tech-related skills)
  const skillType = SKILL_CATALOG[skillId];
  if (skillType && isTechSkill(skillType)) {
    // Gremlins: +10% cost for tech skills
    if (entry.traits?.gremlins) {
      multiplier += 0.1;
    }

    // Tech Empathy: -10% cost for tech skills
    if (entry.traits?.techEmpathy) {
      multiplier -= 0.1;
    }
  }

  return multiplier;
}

/** What players read beside the prices below. */
export const SKILL_PRICE_RULE =
  'As in MekHQ, each step costs the XP price of the level it reaches.';

/**
 * Gets the base skill improvement cost from the skill catalog.
 *
 * Uses the skill's cost array, where costs[N] is the XP price of reaching level N
 * (MekHQ Skill.getCostToImprove reads the level reached).
 * If the skill is not found or the level is out of range, returns a default formula.
 *
 * @param skillId - The skill ID
 * @param currentLevel - The current skill level (0-10)
 * @returns The base XP cost before trait modifiers
 */
function getSkillImprovementCost(
  skillId: string,
  currentLevel: number,
): number {
  const skillType = SKILL_CATALOG[skillId];
  const reached = currentLevel + 1;
  if (skillType && reached >= 1 && reached < skillType.costs.length) {
    return itemAt(skillType.costs, reached);
  }

  // Unknown skill, or a level outside its cost array.
  return 10 * reached;
}

/**
 * Calculates the XP cost to improve a skill, including trait modifiers.
 *
 * Applies trait multipliers to the base skill cost and ensures the final cost
 * is at least 1 XP.
 *
 * Formula:
 * ```
 * finalCost = Math.max(1, Math.round(baseCost * traitMultiplier))
 * ```
 *
 * @param skillId - The skill ID to improve
 * @param currentLevel - The current skill level (0-10)
 * @param entry - The roster entry
 * @returns The XP cost to improve the skill (minimum 1)
 *
 * @example
 * // Reaching level 2 costs 8 XP, entry has Slow Learner (+20%)
 * getSkillImprovementCostWithTraits('gunnery', 1, entry);
 * // Returns: Math.round(8 * 1.2) = 10
 *
 * // Reaching level 1 costs 8 XP, entry has Fast Learner (-20%)
 * getSkillImprovementCostWithTraits('gunnery', 0, entry);
 * // Returns: Math.max(1, Math.round(8 * 0.8)) = 6
 */
export function getSkillImprovementCostWithTraits(
  skillId: string,
  currentLevel: number,
  entry: Pick<ICampaignRosterEntry, 'traits'>,
): number {
  const baseCost = getSkillImprovementCost(skillId, currentLevel);

  const traitMultiplier = calculateTraitMultiplier(entry, skillId);

  // Apply multiplier and round to nearest integer, minimum 1 XP
  return Math.max(1, Math.round(baseCost * traitMultiplier));
}
