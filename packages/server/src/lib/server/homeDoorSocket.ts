/** Which match a guest's socket may join, and how the door turns one away. */

import type { Duplex } from 'node:stream';

import { logger } from '@/utils/logger';

import type { IDoorGame } from './homeDoorPolicy';

import { isGameBattle } from './homeDoorRecord';

/**
 * The match a socket asks for, or null. The only names taken are `matchId`
 * (the client repeats it) and `playerId`, spelled plainly with this guest's
 * id, and `channel=campaign` for a campaign's session. So there is no dice
 * seed, and no match but the battle, the session, or a battle of the session.
 */
export async function socketMatch(
  target: string | undefined,
  game: IDoorGame,
  guest: { readonly playerId: string },
): Promise<string | null> {
  const [path, query, ...rest] = (target ?? '').split('?');
  if (path !== '/api/multiplayer/socket' || rest.length > 0) return null;
  const pairs = new Set((query ?? '').split('&'));
  pairs.delete(`playerId=${encodeURIComponent(guest.playerId)}`);
  const onChannel = pairs.delete('channel=campaign');
  const [match, ...others] = Array.from(pairs);
  if (others.length > 0) return null;
  if (match === `matchId=${encodeURIComponent(game.matchId)}`)
    return onChannel === Boolean(game.campaignId) ? game.matchId : null;
  const id = /^matchId=([\w-]+)$/.exec(match ?? '')?.[1];
  if (!game.campaignId || onChannel || !id) return null;
  return (await isGameBattle(id, game)) ? id : null;
}

export function refuseUpgrade(socket: Duplex, status: string): void {
  logger.warn(`[home-door] refused upgrade: ${status}`);
  // Destroyed, not only ended: a peer that never closes would keep its place.
  socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\n\r\n`, () =>
    socket.destroy(),
  );
}
