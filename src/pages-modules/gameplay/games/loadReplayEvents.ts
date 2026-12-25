import type { IGameEvent } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';
import { assertReadableBattleHistory } from '@/utils/gameplay/battleOpening';

/**
 * Only an absent match is a missing replay. A rejected or corrupt log is an
 * error. The server keeps a hosted co-op mission in the Replay Library, a
 * battle fought in the browser as a match log.
 */
export async function loadReplayEvents(
  gameId: string,
): Promise<readonly IGameEvent[] | null> {
  let events: readonly IGameEvent[];
  if (gameId === 'demo') {
    const { createDemoRecording } = await import('@/engine/demoBattle');
    events = await createDemoRecording();
  } else {
    const hosted = isCoopMissionMatchId(gameId);
    const id = encodeURIComponent(gameId);
    const response = await fetch(
      hosted
        ? `/api/replay-library/encounter/${id}?${REPLAY_FIDELITY_READER_MAX_QUERY}`
        : `/api/matches/${id}?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`Replay request failed (${response.status})`);
    const body: unknown = await response.json();
    events = hosted
      ? (body as { events: readonly IGameEvent[] }).events
      : (body as IPostBattleReport).log;
  }
  assertReadableBattleHistory(events);
  return events;
}
