import type { IAward, IAwardCheckResult, IPilotStats } from '@/types/award';

import { CriteriaType, calculateProgress } from '@/types/award';

type CriteriaValueGetter = (stats: IPilotStats) => number;

const criteriaValueGetters: Partial<Record<CriteriaType, CriteriaValueGetter>> =
  {
    [CriteriaType.TotalKills]: (stats) => stats.combat.totalKills,
    [CriteriaType.KillsInMission]: (stats) => stats.combat.maxKillsInMission,
    [CriteriaType.DamageDealt]: (stats) => stats.combat.totalDamageDealt,
    [CriteriaType.DamageInMission]: (stats) => stats.combat.maxDamageInMission,
    [CriteriaType.MissionsCompleted]: (stats) => stats.career.missionsCompleted,
    [CriteriaType.CampaignsCompleted]: (stats) =>
      stats.career.campaignsCompleted,
    [CriteriaType.ConsecutiveSurvival]: (stats) =>
      stats.career.consecutiveSurvival,
    [CriteriaType.GamesPlayed]: (stats) => stats.career.gamesPlayed,
  };

export function getCriteriaValue(
  stats: IPilotStats,
  criteriaType: CriteriaType,
): number {
  return criteriaValueGetters[criteriaType]?.(stats) ?? 0;
}

/**
 * Whether battle records measure progress toward `award`. Not for years of
 * service: they are granted from a campaign's hire date (`checkTimeAwards`),
 * which career stats do not hold.
 */
export function hasCareerProgress(award: IAward): boolean {
  return award.autoGrantCriteria?.thresholdType !== 'years';
}

/** How far `stats` are toward `award`'s display criteria. Pure. */
export function checkAwardCriteria(
  stats: IPilotStats,
  award: IAward,
): IAwardCheckResult {
  const currentValue = getCriteriaValue(stats, award.criteria.type);
  const threshold = award.criteria.threshold;
  return {
    award,
    earned: currentValue >= threshold,
    progress: calculateProgress(currentValue, threshold),
  };
}
