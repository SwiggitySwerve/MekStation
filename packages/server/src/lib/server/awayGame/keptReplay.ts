/**
 * Puts a finished battle that was fought on a friend's computer in this
 * computer's Replay Library, from the kept record.
 */

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';

import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { publishFinishedRecord } from '@/lib/replay-library/publishRecordReplay';
import { logger } from '@/utils/logger';

/**
 * True once the battle is in the library, which takes only events it can open
 * again. It keys entries by match id, so saving again keeps one entry. Never
 * throws: the record is safe here, and the caller tries again.
 */
export async function saveKeptReplay(
  store: Pick<DurableMatchStore, 'checkMatchRecord' | 'getEvents'>,
  matchId: string,
): Promise<boolean> {
  try {
    const record = store.checkMatchRecord(matchId);
    if (record.kind !== 'intact') return false;
    const events = await store.getEvents(matchId);
    if (!hasCommittedGameEnded(events)) return false;
    return await publishFinishedRecord(
      matchId,
      record.header,
      events,
      "Battle on a Friend's Computer",
    );
  } catch (error) {
    logger.error(`[away-game] match ${matchId} was not saved`, error);
    return false;
  }
}
