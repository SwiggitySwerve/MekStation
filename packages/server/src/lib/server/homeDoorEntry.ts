/** Joining with the host's code or a one-use link from a friend's MekStation. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { GUEST_LIST_FULL } from '@/lib/multiplayer/homeDoorDevices';
import {
  ASK_TO_JOIN,
  BATTLE_STARTED,
  JOIN_WITH_CODE,
  RETURN_TO_GAME,
} from '@/lib/multiplayer/homeDoorGame';
import { homeEntry, readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';

import type { IDoorGuests } from './homeDoorGuests';

import { seatCookies, sessionOf } from './homeDoorCookies';
import { readBody, redirect } from './homeDoorHttp';
import {
  writeBookmarkChoice,
  writeEntryPage,
  writeNoGame,
  writeRefusal,
  writeWayIn,
} from './homeDoorPages';
import { mayEnterGame } from './homeDoorPlayers';
import { confirmedBattlePage, type IDoorGame } from './homeDoorPolicy';
import { readWelcome } from './homeDoorWelcome';

const TOO_MANY_TRIES = 'Too many wrong codes were tried.';

interface IEntry {
  readonly game: IDoorGame;
  readonly guests: IDoorGuests;
}

export async function readDoorForm(
  req: IncomingMessage,
): Promise<URLSearchParams | null> {
  const type = req.headers['content-type'] ?? '';
  const body = type.startsWith('application/x-www-form-urlencoded')
    ? await readBody(req)
    : null;
  return body === null ? null : new URLSearchParams(body);
}

export function doorName(form: URLSearchParams): string | undefined {
  const name = TokenIssueBodySchema.shape.displayName.safeParse(
    form.get('name') ?? '',
  );
  return name.success ? name.data : undefined;
}

const WAIT = '/door/wait';
const WAIT_GAME = WAIT + '?game=';

// A new listener has no record of the old ticket. Keep the guest's selection
// in the wait URL, independently of the cookies used to collect a session.
export function waitTarget(url?: string): { matchId?: string } | null {
  if (url === WAIT) return {};
  if (!url?.startsWith(WAIT_GAME)) return null;
  return readHomeEntry(url.slice(WAIT.length));
}

export function waitLocation(matchId: string): string {
  return WAIT_GAME + encodeURIComponent(matchId);
}

/** A friend's own MekStation, and a page opened before an update, post to /door. */
export function codeEntry(path?: string): boolean {
  return path === '/door' || path === JOIN_WITH_CODE || path === RETURN_TO_GAME;
}

export function selectedGame(form: URLSearchParams | null): string | undefined {
  return form?.get('returnMatchId') ?? undefined;
}

/** A design-only listener has no game to check. Keep the original choice
 * in the page URL or the refusal link until a host opens a game again. */
export async function withoutGame(
  req: IncomingMessage,
  res: ServerResponse,
  path: string | undefined,
  bookmark?: string,
): Promise<void> {
  if (req.method === 'GET') {
    if (path === '/') return writeNoGame(res);
    return writeRefusal(res, waitTarget(req.url)?.matchId ?? bookmark);
  }
  const posted =
    req.method === 'POST' && (codeEntry(path) || req.url === ASK_TO_JOIN);
  return writeRefusal(
    res,
    posted ? selectedGame(await readDoorForm(req)) : undefined,
  );
}

export function requestedGameMatches(
  form: URLSearchParams,
  game: IDoorGame,
  required = false,
): boolean {
  const selected = selectedGame(form);
  return selected === undefined ? !required : selected === game.matchId;
}

/** A second switch must not change the game this choice offers. */
export function writeGameChanged(res: ServerResponse, game: IDoorGame): void {
  writeBookmarkChoice(res, homeEntry(game.matchId), 412);
}

/** Every correction keeps the game that the guest originally selected. */
export function entryRetry(
  res: ServerResponse,
  form: URLSearchParams,
): (status: number, problem: string) => void {
  return (status: number, problem: string) =>
    writeEntryPage(res, status, problem, '', selectedGame(form));
}

export async function join(
  { game, guests }: IEntry,
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
  close: (reason: string) => Promise<void>,
  savedReturn: boolean,
  browserDeviceId: () => string | undefined,
): Promise<void> {
  const form = await readDoorForm(req);
  if (!form) {
    res.setHeader('Connection', 'close');
    return writeRefusal(res);
  }
  if (!requestedGameMatches(form, game, savedReturn))
    return writeGameChanged(res, game);
  const retry = entryRetry(res, form);
  const name = doorName(form);
  if (!name) return retry(400, 'Type a name of up to 64 characters.');
  const verdict = guests.tryCode(form.get('code') ?? '', address);
  if (verdict === 'close-door') {
    retry(401, 'The door is now closed. Ask the host.');
    await close(TOO_MANY_TRIES);
    return;
  }
  if (verdict === 'blocked')
    return retry(429, 'Too many wrong codes from here.');
  if (verdict === 'wrong') return retry(401, 'That code is not right.');
  const earlier = sessionOf(req, game);
  if (!(await mayEnterGame(game, guests.returning(earlier))))
    // The right code identified this battle, even on a first visit to /.
    return writeEntryPage(res, 409, BATTLE_STARTED, '', game.matchId);
  const admitted = await guests.admit(name, earlier, browserDeviceId());
  if (!admitted) return retry(429, GUEST_LIST_FULL);
  sendToGame(res, game, admitted.session);
}

/** New admissions and returning guests must land on the same board. */
export function sendToGame(
  res: ServerResponse,
  game: IDoorGame,
  session?: string,
): void {
  redirect(
    res,
    confirmedBattlePage(game),
    session ? seatCookies(game, session) : [],
  );
}

/** A friend's own MekStation joined and sends their browser on, once. */
export function enter(
  seats: IEntry | undefined,
  res: ServerResponse,
  query: string,
): void {
  const link = readWelcome(query);
  const choose = () =>
    writeBookmarkChoice(
      res,
      homeEntry(seats?.game.matchId ?? link?.matchId),
      403,
    );
  if (!seats || !link || (link.matchId && link.matchId !== seats.game.matchId))
    return choose();
  const { game, guests } = seats;
  const session = guests.redeem(link.pass);
  // Without a selection, a spent link cannot tell us which game to retry.
  if (!session && !link.matchId) return choose();
  if (!session)
    return writeEntryPage(
      res,
      403,
      'That link does not work any more. Open the game from your MekStation again, or type the code.',
      '',
      game.matchId,
    );
  res.setHeader('Set-Cookie', seatCookies(game, session));
  writeWayIn(res, confirmedBattlePage(game));
}
