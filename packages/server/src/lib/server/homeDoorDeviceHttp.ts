/** Device requests are answered by the listener, never forwarded to the app. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { createHash, randomBytes } from 'node:crypto';

import {
  DEVICE_TRY_LATER,
  GUEST_LIST_FULL,
  DEVICE_WAIT_MS,
  deviceChallenge,
} from '@/lib/multiplayer/homeDoorDevices';
import { ASK_TO_JOIN } from '@/lib/multiplayer/homeDoorGame';
import { verifySignature } from '@/services/vault/IdentityService';

import type { IDeviceRequests, DoorAdmission } from './homeDoorDevices';
import type { IDoorGuests } from './homeDoorGuests';
import type { IDoorGame } from './homeDoorPolicy';

import { cookieOf, sessionOf, SESSION_AGE_MS } from './homeDoorCookies';
import {
  writeGameChanged,
  readDoorForm,
  selectedGame,
  sendToGame,
  waitLocation,
  waitTarget,
  doorName,
  requestedGameMatches,
  entryRetry,
} from './homeDoorEntry';
import { redirect, writeJson } from './homeDoorHttp';
import {
  writeDeclined,
  writeEntryPage,
  writeRefusal,
  writeWaitingPage,
} from './homeDoorPages';
import { returningGuest } from './homeDoorPlayers';

const DEVICE = 'mekstation_home_device';
const TICKET = 'mekstation_home_request';

function cookie(name: string, value: string, age: number): string {
  return `${name}=${value}; Path=/door/; Max-Age=${age / 1000}; HttpOnly; SameSite=Strict`;
}
const digest = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');

function browser(req: IncomingMessage) {
  const value = cookieOf(req, DEVICE);
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

export function rememberedBrowser(
  req: IncomingMessage,
  devices: IDeviceRequests,
): { value: string; deviceId: string } | undefined {
  const value = browser(req);
  if (!value) return undefined;
  const deviceId = devices.browserDeviceId(digest(value));
  return deviceId ? { value, deviceId } : undefined;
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
  if (result.kind === 'joined') return sendToGame(res, game, result.session);
  if (result.kind === 'busy' || result.kind === 'full')
    return writeEntryPage(
      res,
      result.kind === 'full' ? 503 : 429,
      result.kind === 'full' ? GUEST_LIST_FULL : DEVICE_TRY_LATER,
      '',
      browserSecret ? game.matchId : undefined,
    );
  if (result.kind === 'declined')
    return browserSecret
      ? writeDeclined(res, returnMatchId)
      : writeJson(res, 403, { declined: true });
  if (result.kind !== 'waiting') return writeRefusal(res, returnMatchId);
  const { ticket, word } = result;
  if (!browserSecret) return writeJson(res, 202, { ticket, word });
  // Even a first Ask now has a chosen game. Keep its retry on /door/return,
  // where the browser sends its /door/ device cookie with a code submission.
  redirect(res, waitLocation(game.matchId), [
    cookie(DEVICE, browserSecret, SESSION_AGE_MS),
    cookie(TICKET, ticket, DEVICE_WAIT_MS),
  ]);
}

export function deviceRoute(req: IncomingMessage): boolean {
  return req.method === 'GET'
    ? waitTarget(req.url) !== null
    : req.method === 'POST' &&
        [
          ASK_TO_JOIN,
          '/door/challenge',
          '/door/request',
          '/door/check',
        ].includes(req.url ?? '');
}

export async function deviceRequest(
  {
    devices,
    game,
    guests,
  }: { devices: IDeviceRequests; game: IDoorGame; guests: IDoorGuests },
  req: IncomingMessage,
  res: ServerResponse,
  address: string,
): Promise<void> {
  const wait = waitTarget(req.url);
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
    return writeWaitingPage(res, result.word, game.matchId);
  }
  const form = await readDoorForm(req);
  if (!form) return writeRefusal(res);
  if (!requestedGameMatches(form, game)) return writeGameChanged(res, game);
  if (req.url === '/door/check')
    return answer(
      res,
      game,
      devices.check(form.get('ticket') ?? '', 'mekstation'),
    );
  const retry = entryRetry(res, form);
  if (req.url !== '/door/request' && !devices.admitRequest(address))
    return retry(429, DEVICE_TRY_LATER);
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
  // Never promote a caller-chosen secret into a remembered credential.
  const value =
    rememberedBrowser(req, devices)?.value ??
    randomBytes(32).toString('base64url');
  return answer(
    res,
    game,
    await devices.request({
      kind: 'browser',
      proof: digest(value),
      displayName: name,
    }),
    value,
    selectedGame(form),
  );
}
