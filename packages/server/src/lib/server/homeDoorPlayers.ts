/** Whom the home door still lets in once a battle has begun. */

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { isMatchParticipant } from '@/lib/multiplayer/server/matchParticipant';

import type { IDoorGame } from './homeDoorPolicy';

/**
 * Whether the door serves this player; `undefined` is somebody new. A co-op
 * campaign and a battle's lobby take anybody who has the code. A battle that
 * has begun, or is over, takes only its own players. A match that is gone has
 * nothing left to guard. A store that cannot answer throws.
 */
export async function mayEnterGame(
  game: IDoorGame,
  playerId: string | undefined,
): Promise<boolean> {
  if (game.campaignId) return true;
  const meta = await getDefaultMatchStore()
    .getMatchMeta(game.matchId)
    .catch((error: unknown) => {
      if (isMatchNotFound(error)) return null;
      throw error;
    });
  if (!meta || meta.status === 'lobby') return true;
  return playerId !== undefined && isMatchParticipant(meta, playerId);
}
