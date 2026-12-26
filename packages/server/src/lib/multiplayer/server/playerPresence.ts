/** Who is here in a hosted match, as its host knows it from the connections. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { PlayerClocks } from './PlayerClocks';

export interface IPlayerPresence {
  /** Whether the player has an open connection to this match. */
  readonly isConnected: (playerId: string) => boolean;
  /** Whether the connection was lost so recently that it may still come back. */
  readonly isReconnecting: (playerId: string) => boolean;
  /** Connected players who are asked right now whether they are there. */
  readonly asked: Pick<PlayerClocks, 'has' | 'players'>;
  /** Players who answered that a short time ago, so nobody asks again. */
  readonly answered: Pick<PlayerClocks, 'has' | 'players'>;
}

type Away = Pick<IMatchMeta, 'away' | 'coopCampaign'>;

/** Connected and not marked as away: such a player can play for another. */
export const isAtTheTable =
  ({ isConnected }: Pick<IPlayerPresence, 'isConnected'>, { away }: Away) =>
  (playerId: string): boolean =>
    isConnected(playerId) && !away?.marked.includes(playerId);

/**
 * Whether the player counts as here: they decide with the others, nobody
 * decides about them, and a teammate cannot give up without them. A co-op
 * campaign's players are connected elsewhere and have no time to reconnect.
 */
export const countsAsHere =
  (presence: IPlayerPresence, meta: Away) =>
  (playerId: string): boolean =>
    isAtTheTable(presence, meta)(playerId) ||
    (!meta.coopCampaign &&
      !meta.away?.marked.includes(playerId) &&
      presence.isReconnecting(playerId));
