/** The cookies by which the home door knows a guest's browser again. */

import type { IncomingMessage } from 'node:http';

import type { IDoorGame } from './homeDoorPolicy';

/** Kept for each game, so another game does not cost a friend their seat. */
const SESSION_COOKIE = 'mekstation_door_session_';
/** How long a browser remembers; a phone drops cookies without an age. */
export const SESSION_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const COOKIE_AGE = `Max-Age=${SESSION_AGE_MS / 1000}`;
/** Not a secret: it only tells the pages they were opened through the door. */
const MARKER_COOKIE = 'mekstation_door';
/** Routing only. A bookmark never authenticates a guest. */
const LOBBY_COOKIE = 'mekstation_door_lobby_';

function gameCookie(prefix: string, matchId: string): string {
  return prefix + matchId.replace(/[^\w-]/g, '_');
}

/** Lobby cookies are path-scoped. Only the session names reach the entry page. */
export function hasOtherGame(req: IncomingMessage, game: IDoorGame): boolean {
  const current = gameCookie(SESSION_COOKIE, game.matchId);
  return (req.headers.cookie ?? '').split(';').some((part) => {
    const [key] = part.trim().split('=');
    return key?.startsWith(SESSION_COOKIE) && key !== current;
  });
}

/** The session this browser holds for the game, if any. */
export function sessionOf(
  req: IncomingMessage,
  game: IDoorGame,
): string | undefined {
  return cookieOf(req, gameCookie(SESSION_COOKIE, game.matchId));
}

export function cookieOf(
  req: IncomingMessage,
  key: string,
): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === key) return value;
  }
  return undefined;
}

/**
 * A closed lobby's code is no longer in the match. Remember which game a
 * bookmark belonged to, independently of which game the host opened today.
 * An old browser or a reused code needs an explicit choice.
 */
export function ownsBookmark(
  req: IncomingMessage,
  game: IDoorGame,
  path: string,
): boolean {
  const sessions = new Set<string>();
  const marked = new Set<string>();
  let owner: string | undefined;
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key?.startsWith(SESSION_COOKIE))
      sessions.add(key.slice(SESSION_COOKIE.length));
    if (!key?.startsWith(LOBBY_COOKIE)) continue;
    marked.add(key.slice(LOBBY_COOKIE.length));
    if (path !== `/multiplayer/lobby/${value}`) continue;
    if (owner) return false;
    owner = key;
  }
  // A session from before lobby cookies existed could own this code too.
  for (const id of sessions) if (!marked.has(id)) return false;
  return owner === gameCookie(LOBBY_COOKIE, game.matchId);
}

/** The cookies that seat a browser in this game. */
export function seatCookies(game: IDoorGame, session: string): string[] {
  return [
    `${gameCookie(SESSION_COOKIE, game.matchId)}=${session}; Path=/; ${COOKIE_AGE}; HttpOnly; SameSite=Strict`,
    `${MARKER_COOKIE}=1; Path=/; ${COOKIE_AGE}; SameSite=Strict`,
    ...(!game.campaignId && game.roomCode !== game.matchId
      ? [
          `${gameCookie(LOBBY_COOKIE, game.matchId)}=${encodeURIComponent(game.roomCode)}; Path=/multiplayer/lobby/; ${COOKIE_AGE}; HttpOnly; SameSite=Strict`,
        ]
      : []),
  ];
}
