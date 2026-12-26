/** Which match a guest's socket may join, and how the door turns one away. */

import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { IPlayerTokenScope } from '@/types/multiplayer/Player';

import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { readCredentialProtocol } from '@/lib/multiplayer/socketCredentialProtocol';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';
import { logger } from '@/utils/logger';

import type { IDoorGuests } from './homeDoorGuests';
import type { IDoorGame } from './homeDoorPolicy';

import { sessionOf } from './homeDoorCookies';
import { returningGuest } from './homeDoorPlayers';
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

/**
 * A campaign guest's token carries no scope: the routes that answer for a
 * campaign's battles refuse a scoped one. The door only takes it for this game.
 */
export function tokenScope(game: IDoorGame): IPlayerTokenScope | undefined {
  return game.campaignId
    ? undefined
    : ({ kind: 'match', id: game.matchId } as const);
}

export async function upgradeGuest(
  req: IncomingMessage,
  socket: Duplex,
  seats: { game: IDoorGame; guests: IDoorGuests },
  accept: (
    matchId: string,
    wire: string,
    playerId: string,
    sessionCurrent: () => boolean,
  ) => void,
): Promise<void> {
  const session = sessionOf(req, seats.game);
  const guest = await returningGuest(seats, session);
  if (!session || !guest || guest === 'not-playing')
    return refuseUpgrade(socket, '403 Forbidden');
  const matchId = await socketMatch(req.url, seats.game, guest);
  if (!matchId) return refuseUpgrade(socket, '403 Forbidden');
  const wire = readCredentialProtocol(req.headers['sec-websocket-protocol']);
  const token = wire ? decodeTokenFromWire(wire) : null;
  const verdict = token
    ? await verifyPlayerToken(token, Date.now(), tokenScope(seats.game))
    : null;
  // A valid token of anyone else, the host included, is not this session's.
  if (
    !wire ||
    !verdict?.ok ||
    verdict.playerId !== guest.playerId ||
    (!seats.game.campaignId && verdict.token.homeSession !== guest.homeSession)
  )
    return refuseUpgrade(socket, '401 Unauthorized');
  // A restarted server has the guest book but no in-memory player profiles.
  const { playerId, publicKey, displayName } = guest;
  await getDefaultPlayerStore().getOrCreatePlayer({
    playerId,
    publicKey,
    displayName,
  });
  const sessionCurrent = seats.guests.sessionCheck(session, playerId);
  accept(matchId, wire, playerId, sessionCurrent);
}
