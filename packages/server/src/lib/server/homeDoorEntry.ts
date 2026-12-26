/** Joining with the host's code or a one-use link from a friend's MekStation. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';

import type { IDoorGuests } from './homeDoorGuests';

import { seatCookies, sessionOf } from './homeDoorCookies';
import { readBody, redirect } from './homeDoorHttp';
import { writeEntryPage, writeRefusal, writeWayIn } from './homeDoorPages';
import { mayEnterGame } from './homeDoorPlayers';
import { doorGamePage, type IDoorGame } from './homeDoorPolicy';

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

export async function join(
  { game, guests }: IEntry,
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
  close: (reason: string) => Promise<void>,
): Promise<void> {
  const form = await readDoorForm(req);
  if (!form) {
    res.setHeader('Connection', 'close');
    return writeRefusal(res);
  }
  const name = doorName(form);
  if (!name)
    return writeEntryPage(res, 400, 'Type a name of up to 64 characters.');
  const verdict = guests.tryCode(form.get('code') ?? '', address);
  if (verdict === 'close-door') {
    writeEntryPage(res, 401, 'The door is now closed. Ask the host.');
    await close(TOO_MANY_TRIES);
    return;
  }
  if (verdict === 'blocked')
    return writeEntryPage(res, 429, 'Too many wrong codes from here.');
  if (verdict === 'wrong')
    return writeEntryPage(res, 401, 'That code is not right.');
  const earlier = sessionOf(req, game);
  if (!(await mayEnterGame(game, guests.returning(earlier))))
    return writeEntryPage(res, 409, BATTLE_STARTED);
  const admitted = await guests.admit(name, earlier);
  if (!admitted) return writeEntryPage(res, 429, 'No more players can join.');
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
  writeWayIn(res);
}
