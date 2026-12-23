import type {
  IPilotCareerStats,
  IPilotCombatStats,
  IPilotStats,
} from '@/types/award';
import type { IPilotBattleRecord } from '@/types/pilot';

import { createEmptyCombatStats, createEmptyCareerStats } from '@/types/award';

type Tally<T> = { -readonly [K in keyof T]: T[K] };

const NO_RECORDS: readonly IPilotBattleRecord[] = [];

function byCampaignOrder(a: IPilotBattleRecord, b: IPilotBattleRecord): number {
  if (a.appliedOn !== b.appliedOn) return a.appliedOn < b.appliedOn ? -1 : 1;
  return a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0;
}

/**
 * A pilot's career stats, folded from its battle records
 * (`IPilot.battleRecords`, one per applied campaign battle). Pure: records
 * are taken in campaign order, (appliedOn, matchId), so any input order gives
 * the same stats. Nothing an outcome carries feeds critical hits, campaigns
 * completed or won, or combat time; those stay 0.
 */
export function derivePilotStats(
  records: readonly IPilotBattleRecord[] = NO_RECORDS,
): IPilotStats {
  const combat: Tally<IPilotCombatStats> = createEmptyCombatStats();
  const career: Tally<IPilotCareerStats> = createEmptyCareerStats();
  let streak = 0;
  const ordered = [...records].sort(byCampaignOrder);
  for (const record of ordered) {
    combat.totalKills += record.kills;
    combat.maxKillsInMission = Math.max(combat.maxKillsInMission, record.kills);
    combat.totalDamageDealt += record.damageDealt;
    combat.maxDamageInMission = Math.max(
      combat.maxDamageInMission,
      record.damageDealt,
    );
    combat.totalDamageReceived += record.damageReceived;
    career.missionsCompleted += 1;
    career.gamesPlayed += 1;
    if (record.survived) career.missionsSurvived += 1;
    // A survival streak is battles lived through without ejecting.
    if (record.survived && !record.ejected) {
      streak += 1;
      career.bestSurvivalStreak = Math.max(career.bestSurvivalStreak, streak);
    } else {
      streak = 0;
    }
    if (record.result === 'victory') career.victories += 1;
    else if (record.result === 'defeat') career.defeats += 1;
    else career.draws += 1;
  }
  career.consecutiveSurvival = streak;
  return {
    combat,
    career,
    updatedAt: ordered[ordered.length - 1]?.appliedOn ?? '',
  };
}
