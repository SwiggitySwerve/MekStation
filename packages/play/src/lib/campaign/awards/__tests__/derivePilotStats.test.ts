/**
 * A pilot's career stats are a pure fold over its per-battle records
 * (`IPilot.battleRecords`, one per applied campaign outcome, keyed by
 * matchId). No counter is stored, so re-applying an outcome can never count
 * it twice (row 2.3.13 PR3a, ruling P5).
 */

import type { IPilotBattleRecord } from '@/types/pilot';

import { derivePilotStats } from '../derivePilotStats';

function record(
  matchId: string,
  appliedOn: string,
  overrides: Partial<IPilotBattleRecord> = {},
): IPilotBattleRecord {
  return {
    matchId,
    campaignId: 'campaign-1',
    contractId: 'contract-1',
    scenarioId: null,
    appliedOn,
    kills: 0,
    damageDealt: 0,
    damageReceived: 0,
    survived: true,
    result: 'victory',
    ...overrides,
  };
}

const RECORDS: readonly IPilotBattleRecord[] = [
  record('m-1', '3025-06-01T00:00:00.000Z', {
    kills: 2,
    damageDealt: 40,
    damageReceived: 10,
  }),
  record('m-2', '3025-06-03T00:00:00.000Z', {
    kills: 1,
    damageDealt: 75,
    damageReceived: 30,
    result: 'defeat',
  }),
  record('m-3', '3025-06-05T00:00:00.000Z', {
    kills: 0,
    damageDealt: 5,
    damageReceived: 60,
    survived: false,
    result: 'draw',
  }),
  record('m-4', '3025-06-07T00:00:00.000Z', { kills: 3, damageDealt: 20 }),
];

describe('derivePilotStats', () => {
  it('reads an empty pilot as all zeros', () => {
    const stats = derivePilotStats([]);
    expect(stats.combat).toEqual({
      totalKills: 0,
      maxKillsInMission: 0,
      totalDamageDealt: 0,
      maxDamageInMission: 0,
      totalDamageReceived: 0,
      criticalHits: 0,
    });
    expect(stats.career).toEqual({
      missionsCompleted: 0,
      missionsSurvived: 0,
      consecutiveSurvival: 0,
      bestSurvivalStreak: 0,
      campaignsCompleted: 0,
      campaignsWon: 0,
      gamesPlayed: 0,
      totalCombatTime: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
    });
    expect(derivePilotStats(undefined)).toEqual(stats);
  });

  it('sums kills and damage and keeps the per-battle maxima', () => {
    expect(derivePilotStats(RECORDS).combat).toEqual({
      totalKills: 6,
      maxKillsInMission: 3,
      totalDamageDealt: 140,
      maxDamageInMission: 75,
      totalDamageReceived: 100,
      criticalHits: 0,
    });
  });

  it('counts every record as a mission and a game, and tallies results', () => {
    const { career } = derivePilotStats(RECORDS);
    expect(career.missionsCompleted).toBe(4);
    expect(career.gamesPlayed).toBe(4);
    expect(career.missionsSurvived).toBe(3);
    expect([career.victories, career.defeats, career.draws]).toEqual([2, 1, 1]);
    // No source in an outcome feeds these.
    expect(career.campaignsCompleted).toBe(0);
    expect(career.campaignsWon).toBe(0);
    expect(career.totalCombatTime).toBe(0);
  });

  it('resets the survival streak at a death and keeps the best streak', () => {
    const streak = [
      record('a', '3025-01-01T00:00:00.000Z'),
      record('b', '3025-01-02T00:00:00.000Z'),
      record('c', '3025-01-03T00:00:00.000Z'),
      record('d', '3025-01-04T00:00:00.000Z', { survived: false }),
      record('e', '3025-01-05T00:00:00.000Z'),
    ];
    const { career } = derivePilotStats(streak);
    expect(career.consecutiveSurvival).toBe(1);
    expect(career.bestSurvivalStreak).toBe(3);
  });

  it('orders by (appliedOn, matchId), so a shuffled input folds the same', () => {
    const sameDay = [
      record('z-late', '3025-02-01T00:00:00.000Z'),
      record('a-early', '3025-02-01T00:00:00.000Z', { survived: false }),
      record('b-next', '3025-02-02T00:00:00.000Z'),
    ];
    // a-early (dead) then z-late then b-next: the current streak is 2.
    expect(derivePilotStats(sameDay).career.consecutiveSurvival).toBe(2);
    const shuffled = [sameDay[2], sameDay[0], sameDay[1]];
    expect(derivePilotStats(shuffled)).toEqual(derivePilotStats(sameDay));
    expect(derivePilotStats([...RECORDS].reverse())).toEqual(
      derivePilotStats(RECORDS),
    );
  });

  it('stamps the latest campaign date, never the wall clock', () => {
    expect(derivePilotStats(RECORDS).updatedAt).toBe(
      '3025-06-07T00:00:00.000Z',
    );
    expect(derivePilotStats([]).updatedAt).toBe('');
  });
});
