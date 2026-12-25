/**
 * Puts a finished battle that was fought on a friend's computer in this
 * computer's Replay Library, from the kept record.
 */

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';

import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { publishFinishedRecord } from '@/lib/replay-library/publishRecordReplay';
import { logger } from '@/utils/logger';

/**
 * The library keys entries by match id, so saving again keeps one entry.
 * Never throws: the record is safe here, and the next start saves again.
 */
export async function saveKeptReplay(
  store: Pick<DurableMatchStore, 'checkMatchRecord' | 'getEvents'>,
  matchId: string,
): Promise<void> {
  try {
    const record = store.checkMatchRecord(matchId);
    if (record.kind !== 'intact') return;
    const events = await store.getEvents(matchId);
    if (!hasCommittedGameEnded(events)) return;
    await publishFinishedRecord(
      matchId,
      record.header,
      events,
      "Battle on a Friend's Computer",
    );
  } catch (error) {
    logger.error(`[away-game] match ${matchId} was not saved`, error);
  }
}
