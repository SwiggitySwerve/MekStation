import type { IAward } from '@/types/award/AwardInterfaces';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot/PilotInterfaces';

import { AutoAwardCategory } from '@/types/campaign/awards/autoAwardTypes';

import { checkAwardCriteria } from './awardCriteria';
import { derivePilotStats } from './derivePilotStats';

// =============================================================================
// Checker Context
// =============================================================================

export interface ICheckerContext {
  readonly currentDate: string;
  /** This person's battles in this campaign since they were hired, in order. */
  readonly battles: readonly IPilotBattleRecord[];
}

// =============================================================================
// Helper Functions
// =============================================================================

function getAwardsForCategory(
  awards: readonly IAward[],
  category: AutoAwardCategory,
): IAward[] {
  return awards.filter((a) => a.autoGrantCriteria?.category === category);
}

// =============================================================================
// Category Checkers
//
// NPC behavior for all checkers: SKIP — pilot===null means no vault identity;
// awards are vault-only per Council #2 NPC domain matrix.
// =============================================================================

/**
 * Check awards gated on total kill count.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (provides campaignKills)
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 */
export function checkKillAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  return getAwardsForCategory(awards, AutoAwardCategory.KILL).filter(
    (award) => entry.campaignKills >= award.autoGrantCriteria!.threshold,
  );
}

/**
 * Check awards gated on total missions completed.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (provides campaignMissions)
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 */
export function checkScenarioAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  return getAwardsForCategory(awards, AutoAwardCategory.SCENARIO).filter(
    (award) => entry.campaignMissions >= award.autoGrantCriteria!.threshold,
  );
}

/**
 * Check awards gated on years of service since hire date.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (provides hireDate)
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 * @param context - checker context with currentDate
 */
export function checkTimeAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
  context: ICheckerContext,
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  const hireDate =
    entry.hireDate instanceof Date ? entry.hireDate : new Date(entry.hireDate);
  const currentDate = new Date(context.currentDate);
  const yearsOfService =
    (currentDate.getTime() - hireDate.getTime()) /
    (365.25 * 24 * 60 * 60 * 1000);

  return getAwardsForCategory(awards, AutoAwardCategory.TIME).filter(
    (award) => yearsOfService >= award.autoGrantCriteria!.threshold,
  );
}

/**
 * Check awards gated on combat skill level (gunnery/piloting).
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (not used for skills; pilot is required)
 * @param pilot - vault pilot providing skills or null for NPCs
 * @param awards - awards pool to evaluate
 */
export function checkSkillAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  return getAwardsForCategory(awards, AutoAwardCategory.SKILL).filter(
    (award) => {
      const criteria = award.autoGrantCriteria!;
      const skillId = criteria.skillId;

      if (skillId === 'gunnery') {
        return pilot.skills.gunnery <= criteria.threshold;
      }
      if (skillId === 'piloting') {
        return pilot.skills.piloting <= criteria.threshold;
      }
      // Generic skill award: use the better of the two combat skills
      return (
        Math.min(pilot.skills.gunnery, pilot.skills.piloting) <=
        criteria.threshold
      );
    },
  );
}

/**
 * Check awards gated on numeric rank index.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (provides rankIndex)
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 */
export function checkRankAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  return getAwardsForCategory(awards, AutoAwardCategory.RANK).filter(
    (award) => {
      const criteria = award.autoGrantCriteria!;
      const rankLevel = entry.rankIndex ?? 0;
      const mode = criteria.rankMode ?? 'inclusive';

      if (mode === 'promotion') return rankLevel === criteria.threshold;
      if (mode === 'exclusive') return rankLevel > criteria.threshold;
      return rankLevel >= criteria.threshold;
    },
  );
}

/**
 * Check awards gated on accumulated injury count.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 *
 * @param entry - campaign roster entry (provides injuries array)
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 */
export function checkInjuryAwards(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
): IAward[] {
  if (pilot === null) return []; // NPCs ineligible for vault-awards
  const injuries = entry.injuries ?? [];
  return getAwardsForCategory(awards, AutoAwardCategory.INJURY).filter(
    (award) => injuries.length >= award.autoGrantCriteria!.threshold,
  );
}

// =============================================================================
// Categories Judged From Battle Records
// =============================================================================

/** Catalog awards for an event, by the `eventType` their criteria name. */
const BATTLE_EVENTS: Readonly<
  Record<string, (battles: readonly IPilotBattleRecord[]) => boolean>
> = {
  return_after_ejection: (battles) =>
    battles.slice(0, -1).some((battle) => battle.ejected),
  victory_outnumbered: (battles) =>
    battles.some((battle) => battle.wonOutnumbered),
  sole_survivor_victory: (battles) =>
    battles.some((battle) => battle.soleSurvivorWin),
};

/**
 * Check the awards whose own catalog `criteria` are met by the person's
 * battles: an event one of them saw, or a tally over all of them. A survival
 * streak counts the best one, so a run since broken still earns its award.
 *
 * NPC behavior: SKIP — pilot===null → ineligible (vault-only).
 */
export function checkBattleRecordAwards(
  _entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
  context: ICheckerContext,
): IAward[] {
  if (pilot === null) return [];
  const { combat, career, updatedAt } = derivePilotStats(context.battles);
  const stats = {
    combat,
    career: { ...career, consecutiveSurvival: career.bestSurvivalStreak },
    updatedAt,
  };
  return awards.filter((award) => {
    const event = award.criteria.conditions?.eventType;
    return typeof event === 'string'
      ? BATTLE_EVENTS[event]?.(context.battles) === true
      : checkAwardCriteria(stats, award).earned;
  });
}

// =============================================================================
// Master Dispatcher
// =============================================================================

type AwardCategoryChecker = (
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
  context: ICheckerContext,
) => IAward[];

const AWARD_CATEGORY_CHECKERS: Readonly<
  Record<AutoAwardCategory, AwardCategoryChecker>
> = {
  [AutoAwardCategory.KILL]: checkKillAwards,
  [AutoAwardCategory.SCENARIO]: checkScenarioAwards,
  [AutoAwardCategory.TIME]: checkTimeAwards,
  [AutoAwardCategory.SKILL]: checkSkillAwards,
  [AutoAwardCategory.RANK]: checkRankAwards,
  [AutoAwardCategory.INJURY]: checkInjuryAwards,
  [AutoAwardCategory.SCENARIO_KILL]: checkBattleRecordAwards,
  [AutoAwardCategory.COMBAT]: checkBattleRecordAwards,
  [AutoAwardCategory.SURVIVAL]: checkBattleRecordAwards,
  [AutoAwardCategory.SERVICE]: checkBattleRecordAwards,
  [AutoAwardCategory.SPECIAL]: checkBattleRecordAwards,
};

/**
 * Route an award category to its checker function.
 *
 * NPC behavior: SKIP — pilot===null causes all checkers to return [].
 * A category outside the enum (a saved config's) has no checker.
 *
 * @param category - award category to check
 * @param entry - campaign roster entry
 * @param pilot - vault pilot or null for NPCs
 * @param awards - awards pool to evaluate
 * @param context - checker context with currentDate
 */
export function checkAwardsForCategory(
  category: AutoAwardCategory,
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  awards: readonly IAward[],
  context: ICheckerContext,
): IAward[] {
  return (
    AWARD_CATEGORY_CHECKERS[category]?.(entry, pilot, awards, context) ?? []
  );
}
