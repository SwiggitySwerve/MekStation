/**
 * Puts a finished battle that was fought on a friend's computer in this
 * computer's Replay Library, from the kept record.
 */

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import type { IMatchRecordPlayer } from '@/lib/multiplayer/server/matchRecordTypes';

import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { publishServerReplay } from '@/lib/replay-library/publishServerReplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { logger } from '@/utils/logger';

function namesOf(
  players: readonly IMatchRecordPlayer[],
  side: IMatchRecordPlayer['side'],
): string {
  return players
    .flatMap((player) =>
      player.side === side && player.displayName ? [player.displayName] : [],
    )
    .join(' and ');
}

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
    const { players } = record.header;
    await publishServerReplay(events, deriveState(matchId, events), {
      // No encounter of this computer; the match id finds nothing.
      encounterId: matchId,
      encounterName: "Battle on a Friend's Computer",
      templateType: null,
      playerForceSummary: namesOf(players, 'player'),
      opponentSummary: namesOf(players, 'opponent'),
    });
  } catch (error) {
    logger.error(`[away-game] match ${matchId} was not saved`, error);
  }
}
