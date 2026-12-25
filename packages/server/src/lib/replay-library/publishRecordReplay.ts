/** Puts a battle, or its first part, in the Replay Library from its record. */
import type {
  IMatchRecordHeader,
  IMatchRecordPlayer,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameEvent } from '@/types/gameplay';

import { deriveState } from '@/utils/gameplay/gameState';

import { publishPvPReplay, publishServerReplay } from './publishServerReplay';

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

/**
 * The same for a finished battle. With players named on two sides or more it
 * is filed as a match between them, otherwise under `title`.
 */
export async function publishFinishedRecord(
  matchId: string,
  header: Pick<IMatchRecordHeader, 'players'>,
  events: readonly IGameEvent[],
  title: string,
): Promise<void> {
  const sides = Array.from(new Set(header.players.map(({ side }) => side)))
    .map((side) => ({ side, name: namesOf(header.players, side) }))
    .filter(({ side, name }) => side && name);
  const [first, ...others] = sides;
  if (!first || others.length === 0)
    return publishRecordReplay(matchId, header, events, title);
  const state = deriveState(matchId, events);
  const winner = sides.find(({ side }) => side === state.result?.winner);
  await publishPvPReplay(events, state, {
    playerName: first.name,
    opponentName: others.map(({ name }) => name).join(' vs '),
    // Between two sides the entry's own winner says it.
    ...(others.length > 1 && winner && { winnerName: winner.name }),
  });
}
