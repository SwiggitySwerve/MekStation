/** Puts a battle, or its first part, in the Replay Library from its record. */
import type {
  IMatchRecordHeader,
  IMatchRecordPlayer,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameEvent } from '@/types/gameplay';

import { deriveState } from '@/utils/gameplay/gameState';

import { publishServerReplay } from './publishServerReplay';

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

export async function publishRecordReplay(
  matchId: string,
  { players }: Pick<IMatchRecordHeader, 'players'>,
  events: readonly IGameEvent[],
  title: string,
): Promise<void> {
  await publishServerReplay(events, deriveState(matchId, events), {
    // No encounter of this computer; the match id finds nothing.
    encounterId: matchId,
    encounterName: title,
    templateType: null,
    playerForceSummary: namesOf(players, 'player'),
    opponentSummary: namesOf(players, 'opponent'),
  });
}
