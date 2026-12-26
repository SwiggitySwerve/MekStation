/** Device requests are answered by the listener, never forwarded to the app. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { createHash, randomBytes } from 'node:crypto';

import {
  DEVICE_WAIT_MS,
  deviceChallenge,
} from '@/lib/multiplayer/homeDoorDevices';
import { homeEntry, readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { verifySignature } from '@/services/vault/IdentityService';

import type { IDeviceRequests, DoorAdmission } from './homeDoorDevices';
import type { IDoorGuests } from './homeDoorGuests';

import {
  cookieOf,
  seatCookies,
  sessionOf,
  SESSION_AGE_MS,
} from './homeDoorCookies';
import {
  readDoorForm,
  doorName,
  requestedGameMatches,
  entryRetry,
} from './homeDoorEntry';
import { redirect, writeJson } from './homeDoorHttp';
import {
  writeBookmarkChoice,
  writeEntryPage,
  writePage,
  writeRefusal,
} from './homeDoorPages';
import { returningGuest } from './homeDoorPlayers';
import { doorGamePage, type IDoorGame } from './homeDoorPolicy';

const DEVICE = 'mekstation_home_device';
const TICKET = 'mekstation_home_request';
const TRY_LATER = 'Too many requests. Try again in two minutes.';
const ASK = '/door/ask';
const WAIT = '/door/wait';
const WAIT_GAME = WAIT + '?game=';

// A new listener has no record of the old ticket. Keep the guest's selection
// in the wait URL, independently of the cookies used to collect a session.
function waitTarget(url?: string): { matchId?: string } | null {
  if (url === WAIT) return {};
  if (!url?.startsWith(WAIT_GAME)) return null;
  return readHomeEntry(url.slice(WAIT.length));
}

function cookie(name: string, value: string, age: number): string {
  return `${name}=${value}; Path=/door/; Max-Age=${age / 1000}; HttpOnly; SameSite=Strict`;
}
const digest = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');

function browser(req: IncomingMessage) {
  const value = cookieOf(req, DEVICE);
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

function raw(value: string, length: number) {
  const bytes = Buffer.from(value, 'base64');
  return bytes.length === length && bytes.toString('base64') === value
    ? new Uint8Array(bytes)
    : null;
}

async function verify(
  devices: IDeviceRequests,
  game: IDoorGame,
  authority: string,
  form: URLSearchParams,
  name: string,
) {
  const nonce = form.get('nonce') ?? '';
  if (!devices.consume(nonce, name)) return null;
  const key = form.get('publicKey') ?? '';
  const bytes = raw(key, 32);
  const signature = raw(form.get('signature') ?? '', 64);
  if (!signature || !bytes) return null;
  const message = deviceChallenge(nonce, authority, game.matchId, name);
  return (await verifySignature(
    new TextEncoder().encode(message),
    signature,
    bytes,
  ).catch(() => false))
    ? key
    : null;
}

function answer(
  res: ServerResponse,
  game: IDoorGame,
  result: DoorAdmission,
  browserSecret?: string,
  returnMatchId?: string,
) {
  if (result.kind === 'joined')
    return redirect(res, doorGamePage(game), seatCookies(game, result.session));
  if (result.kind === 'busy')
    return writeEntryPage(
      res,
      429,
      TRY_LATER,
      '',
      browserSecret ? game.matchId : undefined,
    );
  if (result.kind !== 'waiting') return writeRefusal(res, returnMatchId);
  const { ticket, word } = result;
  if (!browserSecret) return writeJson(res, 202, { ticket, word });
  const location = returnMatchId
    ? WAIT_GAME + encodeURIComponent(returnMatchId)
    : WAIT;
  redirect(res, location, [
    cookie(DEVICE, browserSecret, SESSION_AGE_MS),
    cookie(TICKET, ticket, DEVICE_WAIT_MS),
  ]);
}

export function deviceRoute(req: IncomingMessage): boolean {
  return req.method === 'GET'
    ? waitTarget(req.url) !== null
    : req.method === 'POST' &&
        [ASK, '/door/challenge', '/door/request', '/door/check'].includes(
          req.url ?? '',
        );
}

export async function deviceRequest(
  seats:
    | { devices: IDeviceRequests; game: IDoorGame; guests: IDoorGuests }
    | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
): Promise<void> {
  const wait = waitTarget(req.url);
  if (!seats) {
    // While only designs are shared, a retry still belongs to the chosen game.
    const selected =
      req.url === ASK
        ? (await readDoorForm(req))?.get('returnMatchId')
        : wait?.matchId;
    return writeRefusal(res, selected ?? undefined);
  }
  const { devices, game, guests } = seats;
  if (wait) {
    const value = browser(req);
    if (!value || (wait.matchId && wait.matchId !== game.matchId))
      return writeRefusal(res, wait.matchId);
    const result = devices.check(
      cookieOf(req, TICKET) ?? '',
      'browser',
      digest(value),
    );
    if (result.kind !== 'waiting')
      return answer(res, game, result, value, wait.matchId);
    return writePage(
      res,
      200,
      `<meta http-equiv="refresh" content="2">
<h1>Waiting for the Host</h1>
<p>Check word <strong>${result.word}</strong></p>
<p>Tell the host this word. Ask them to press Allow if it matches.</p>
<p><a href="${homeEntry(game.matchId)}">Enter Code</a></p>`,
    );
  }
  const form = await readDoorForm(req);
  if (!form) return writeRefusal(res);
  if (!requestedGameMatches(form, game))
    return writeBookmarkChoice(res, '/', 412);
  if (req.url === '/door/check')
    return answer(
      res,
      game,
      devices.check(form.get('ticket') ?? '', 'mekstation'),
    );
  const retry = entryRetry(res, form);
  if (req.url !== '/door/request' && !devices.admitRequest(address))
    return retry(429, TRY_LATER);
  const name = doorName(form);
  if (!name) return retry(400, 'Type a name of up to 64 characters.');
  if (req.url === '/door/challenge')
    return writeJson(res, 200, devices.challenge(name));
  // Host already matched the listener's exact bound address and port.
  const signed = req.url === '/door/request';
  const proof = signed
    ? await verify(devices, game, req.headers.host!, form, name)
    : null;
  if (signed && !proof) return writeRefusal(res);

  // Asking twice with the same game's valid cookie must not spend a second seat.
  const session = sessionOf(req, game);
  if (session) {
    const guest = await returningGuest({ game, guests }, session);
    if (guest && guest !== 'not-playing')
      return answer(res, game, { kind: 'joined', session });
  }
  if (proof) {
    return answer(
      res,
      game,
      await devices.request({ kind: 'mekstation', proof, displayName: name }),
    );
  }
  const earlier = browser(req);
  // Never promote a caller-chosen secret into a remembered credential.
  const value =
    earlier && devices.knowsBrowser(digest(earlier))
      ? earlier
      : randomBytes(32).toString('base64url');
  return answer(
    res,
    game,
    await devices.request({
      kind: 'browser',
      proof: digest(value),
      displayName: name,
    }),
    value,
    form.get('returnMatchId') ?? undefined,
  );
}
