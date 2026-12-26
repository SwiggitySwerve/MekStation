/** Whom the home door still lets in once a battle has begun. */

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { isMatchParticipant } from '@/lib/multiplayer/server/matchParticipant';

import type { IDoorGuest, IDoorGuests } from './homeDoorGuests';
import type { IDoorGame } from './homeDoorPolicy';

/**
 * Whether the door serves this player; `undefined` is somebody new. A co-op
 * campaign and a battle's lobby take anybody who has the code. A battle that
 * has begun, or is over, takes only its own players, also one whose seat the
 * computer got since: the record names who played when it began. A match that
 * is gone has nothing left to guard. A store that cannot answer throws.
 */
export async function mayEnterGame(
  game: IDoorGame,
  playerId: string | undefined,
): Promise<boolean> {
  if (game.campaignId) return true;
  const store = getDefaultMatchStore();
  const meta = await store
    .getMatchMeta(game.matchId)
    .catch((error: unknown) => {
      if (isMatchNotFound(error)) return null;
      throw error;
    });
  if (!meta || meta.status === 'lobby') return true;
  if (playerId === undefined) return false;
  return (
    isMatchParticipant(meta, playerId) ||
    (store
      .matchRecordHeader?.(game.matchId)
      ?.players.some((player) => player.playerId === playerId) ??
      false)
  );
}

/** Check the seat before spending one of the listener's eight places. */
export async function returningGuest(
  { game, guests }: { readonly game: IDoorGame; readonly guests: IDoorGuests },
  session: string | undefined,
): Promise<IDoorGuest | 'not-playing' | undefined> {
  const playerId = guests.returning(session);
  if (!playerId) return undefined;
  if (!(await mayEnterGame(game, playerId))) return 'not-playing';
  // A newer session may have replaced this one while the store answered.
  const guest = guests.guestOf(session);
  return guest?.playerId === playerId ? guest : undefined;
}
