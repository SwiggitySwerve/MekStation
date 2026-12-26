/** Joining with the host's code or a one-use link from a friend's MekStation. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';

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
import { confirmedBattlePage, type IDoorGame } from './homeDoorPolicy';
import { readWelcome } from './homeDoorWelcome';

const TOO_MANY_TRIES = 'Too many wrong codes were tried.';

interface IEntry {
  readonly game: IDoorGame;
  readonly guests: IDoorGuests;
}

/** A second switch must not change the game this choice offers. */
export function writeGameChanged(res: ServerResponse, game: IDoorGame): void {
  writeBookmarkChoice(res, homeEntry(game.matchId), 412);
}

export async function join(
  { game, guests }: IEntry,
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
  close: (reason: string) => Promise<void>,
  savedReturn: boolean,
): Promise<void> {
  const type = req.headers['content-type'] ?? '';
  const body = type.startsWith('application/x-www-form-urlencoded')
    ? await readBody(req)
    : null;
  if (body === null) {
    res.setHeader('Connection', 'close');
    return writeRefusal(res);
  }
  const form = new URLSearchParams(body);
  const selected = form.get('returnMatchId');
  if ((savedReturn || selected !== null) && selected !== game.matchId)
    return writeGameChanged(res, game);
  const retry = (status: number, problem: string) =>
    writeEntryPage(res, status, problem, '', selected ?? undefined);
  const name = TokenIssueBodySchema.shape.displayName.safeParse(
    form.get('name') ?? '',
  );
  if (!name.success || name.data === undefined)
    return retry(400, 'Type a name of up to 64 characters.');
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
  const admitted = await guests.admit(name.data, earlier);
  if (!admitted) return retry(429, 'No more players can join.');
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
