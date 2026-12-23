import type { IPilotBattleRecord } from '@/types/pilot';

import { usePilotStore } from '@/stores/usePilotStore';
import { markUnsavedPilotAwards } from '@/stores/usePilotStore.api';

// The record is built by the pure core; this module only commits it.
export { buildBattleRecord } from './postBattleProcessor.deltas';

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
