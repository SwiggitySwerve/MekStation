import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { usePilotStore } from '@/stores/usePilotStore';
import { markUnsavedPilotAwards } from '@/stores/usePilotStore.api';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

/** What one applied campaign battle did for one vault pilot. */
export function buildBattleRecord(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  report: IUnitReport | undefined,
): IPilotBattleRecord {
  const { winner } = outcome.report;
  return {
    matchId: outcome.matchId,
    campaignId: campaign.id,
    contractId: outcome.contractId,
    scenarioId: outcome.scenarioId,
    appliedOn: campaign.currentDate.toISOString(),
    kills: Math.max(0, report?.kills ?? 0),
    damageDealt: report?.damageDealt ?? 0,
    damageReceived: report?.damageReceived ?? 0,
    survived:
      !delta.pilotState.killed &&
      delta.pilotState.finalStatus !== PilotFinalStatus.KIA,
    result:
      winner === GameSide.Player
        ? 'victory'
        : winner === 'draw'
          ? 'draw'
          : 'defeat',
  };
}

/**
 * Append each pilot's record to its vault `battleRecords`, in memory, unless
 * the pilot already holds that matchId (a re-apply after a campaign save that
 * never landed). The written pilots are marked unsaved, like award grants, so
 * a list load keeps them until their save settles or the day is rolled back.
 */
export function commitBattleRecords(
  records: ReadonlyMap<string, IPilotBattleRecord>,
): void {
  if (records.size === 0) return;
  const written: string[] = [];
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((pilot) => {
      const record = records.get(pilot.id);
      const held = pilot.battleRecords ?? [];
      if (!record || held.some((r) => r.matchId === record.matchId)) {
        return pilot;
      }
      written.push(pilot.id);
      return { ...pilot, battleRecords: [...held, record] };
    }),
  }));
  markUnsavedPilotAwards(written);
}
