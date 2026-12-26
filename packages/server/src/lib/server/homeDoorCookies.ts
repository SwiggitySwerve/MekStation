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

function sessionCookie(matchId: string): string {
  return SESSION_COOKIE + matchId.replace(/[^\w-]/g, '_');
}

/** The session this browser holds for the game, if any. */
export function sessionOf(
  req: IncomingMessage,
  game: IDoorGame,
): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === sessionCookie(game.matchId)) return value;
  }
  return undefined;
}

/** The cookies that seat a browser in this game. */
export function seatCookies(game: IDoorGame, session: string): string[] {
  return [
    `${sessionCookie(game.matchId)}=${session}; Path=/; ${COOKIE_AGE}; HttpOnly; SameSite=Strict`,
    `${MARKER_COOKIE}=1; Path=/; ${COOKIE_AGE}; SameSite=Strict`,
  ];
}
