/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import type { IGameEvent } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import { assertReadableBattleHistory } from '@/utils/gameplay/battleOpening';

/** Only an absent match is a missing replay. A rejected or corrupt log is an error. */
export async function loadReplayEvents(
  gameId: string,
): Promise<readonly IGameEvent[] | null> {
  let events: readonly IGameEvent[];
  if (gameId === 'demo') {
    const { createDemoRecording } = await import('@/engine/demoBattle');
    events = await createDemoRecording();
  } else {
    const response = await fetch(
      `/api/matches/${encodeURIComponent(gameId)}?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`Replay request failed (${response.status})`);
    const report = (await response.json()) as IPostBattleReport;
    events = report.log;
  }
  assertReadableBattleHistory(events);
  return events;
}
