/** Joining with the host's code or a one-use link from a friend's MekStation. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';

import type { IDoorGuests } from './homeDoorGuests';

import { seatCookies, sessionOf } from './homeDoorCookies';
import { readBody, redirect } from './homeDoorHttp';
import {
  writeBookmarkChoice,
  writeEntryPage,
  writeRefusal,
  writeWayIn,
} from './homeDoorPages';
import { mayEnterGame } from './homeDoorPlayers';
import {
  confirmedBattlePage,
  doorGamePage,
  type IDoorGame,
} from './homeDoorPolicy';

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

export function requestedGameMatches(
  form: URLSearchParams,
  game: IDoorGame,
  required = false,
): boolean {
  const selected = form.get('returnMatchId');
  return selected === null ? !required : selected === game.matchId;
}

/** Every correction keeps the game that the guest originally selected. */
export function entryRetry(res: ServerResponse, form: URLSearchParams) {
  return (status: number, problem: string) =>
    writeEntryPage(
      res,
      status,
      problem,
      '',
      form.get('returnMatchId') ?? undefined,
    );
}

export async function join(
  { game, guests }: IEntry,
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
  close: (reason: string) => Promise<void>,
  savedReturn: boolean,
): Promise<void> {
  const form = await readDoorForm(req);
  if (!form) {
    res.setHeader('Connection', 'close');
    return writeRefusal(res);
  }
  if (!requestedGameMatches(form, game, savedReturn))
    return writeBookmarkChoice(res, '/', 412);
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
    return retry(409, BATTLE_STARTED);
  const admitted = await guests.admit(name, earlier);
  if (!admitted) return retry(429, 'No more players can join.');
  redirect(res, doorGamePage(game), seatCookies(game, admitted.session));
}

/** A friend's own MekStation joined and sends their browser on, once. */
export function enter(
  { game, guests }: IEntry,
  res: ServerResponse,
  query: string,
): void {
  const pass = /^\?pass=([\w-]{43})$/.exec(query)?.[1];
  const session = pass && guests.redeem(pass);
  if (!session)
    return writeEntryPage(
      res,
      403,
      'That link does not work any more. Open the game from your MekStation again, or type the code.',
    );
  res.setHeader('Set-Cookie', seatCookies(game, session));
  writeWayIn(res, confirmedBattlePage(game));
}
