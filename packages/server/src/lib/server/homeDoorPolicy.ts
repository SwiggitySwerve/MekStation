/**
 * What the home door (homeDoor.ts) lets through: which addresses it may bind,
 * which peers and headers it takes, and the only requests a guest with a
 * session may send. Everything not listed here is refused.
 *
 * The same-host guard reads a path widely, to guard more. An allow list must
 * read it narrowly, so a target is taken only when its raw form, its decoded
 * form and the guard's reading of it name the same path.
 */

import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

import { isApiRequestTarget, routedPath } from '@/lib/api/sameHostGuard';
import { readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { parseRoomCode } from '@/lib/p2p/roomCodes';
import { LIFECYCLE_RULES_REQUEST_HEADER } from '@/types/campaign/ContractLifecycleRules';
import { isValidUUID } from '@/utils/uuid';

import { ipv4 } from './homeAddresses';
import {
  DOOR_GUEST_HEADER,
  isCampaignPage,
  isCampaignRequest,
} from './homeDoorCampaign';
import { isRecordPath } from './homeDoorRecord';

/** Whether a peer is on the network the door is bound to. */
export function sameSubnet(
  peer: string | undefined,
  bound: { readonly address: string; readonly netmask: string },
): boolean {
  const [a, b, mask] = [
    ipv4((peer ?? '').replace(/^::ffff:/i, '')),
    ipv4(bound.address),
    ipv4(bound.netmask),
  ];
  if (a === null || b === null || mask === null || mask === 0) return false;
  return (a & mask) >>> 0 === (b & mask) >>> 0;
}

/**
 * Host must be exactly the bound address and port, so a rebinding page cannot
 * reach the door under its own name. Origin is absent or that same origin, and
 * Sec-Fetch-Site absent, `same-origin` or `none`.
 */
export function doorHeadersOk(
  req: {
    readonly headers: IncomingHttpHeaders;
    readonly rawHeaders: readonly string[];
  },
  authority: string,
): boolean {
  const hosts = req.rawHeaders.filter(
    (value, index) => index % 2 === 0 && value.toLowerCase() === 'host',
  );
  if (hosts.length !== 1 || req.headers.host !== authority) return false;
  const { origin } = req.headers;
  if (origin !== undefined && origin !== `http://${authority}`) return false;
  const site = req.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}

/**
 * The path and query of a target spelled plainly, or null. Refused: an
 * absolute address, a backslash, an empty or dot segment, a trailing slash,
 * and any encoding that hides a slash, a dot segment or a second encoding.
 */
export function plainTarget(
  target: string | undefined,
): { raw: string; path: string; query: string } | null {
  if (!target || !target.startsWith('/') || target.includes('#')) return null;
  const at = target.indexOf('?');
  const raw = at < 0 ? target : target.slice(0, at);
  const query = at < 0 ? '' : target.slice(at);
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const segments = path.split('/');
  if (
    /[%\\?#\u0000-\u001f\u007f]/.test(path) ||
    segments.length !== raw.split('/').length ||
    (path !== '/' &&
      segments.slice(1).some((s) => ['', '.', '..'].includes(s))) ||
    routedPath(target) !== path.toLowerCase()
  ) {
    return null;
  }
  return { raw, path, query };
}

/** Files the app serves to anyone who may open it: code, unit data, icons and fonts. */
const PUBLIC_FILE =
  /^\/(_next\/static\/.+|data\/(units|equipment)\/.+\.json|icons\/[\w.-]+|fonts\/[\w-]+\.woff2|manifest\.json|favicon\.ico)$/;

export type DoorRoute =
  /** Handed to the app. */
  | 'app'
  /** Answered by the door: the guest's own player token. */
  | 'identity'
  /** Only the lobby of this game, never a later user of its code. */
  | 'invite'
  /** Answered by the door: the game's build and battles, for a friend's own MekStation. */
  | 'game'
  /** Answered by the door: a page of a battle's signed record. */
  | 'record'
  /** Answered by the door: a one-time way in for the guest's browser. */
  | 'pass'
  /** A page the guest is sent on from, to the game. */
  | 'home'
  /** A confirmed link to another battle must never open this one automatically. */
  | 'check-battle'
  /** A lobby code, which another game may also have used. */
  | 'bookmark';

/** The game the door is open for: a battle, or a co-op campaign. */
export interface IDoorGame {
  readonly matchId: string;
  /** What the game's page goes by: its code, or `matchId` in a running battle. */
  readonly roomCode: string;
  /** Set for a co-op campaign, whose session `matchId` then is. */
  readonly campaignId?: string;
}

/** A room code alone is a legacy bookmark, never a new destination. */
function doorGamePage({ roomCode, campaignId }: IDoorGame): string {
  return campaignId
    ? `/gameplay/campaigns/${encodeURIComponent(campaignId)}`
    : `/multiplayer/lobby/${encodeURIComponent(roomCode)}`;
}

function lobbyPageId(path: string): string | undefined {
  return /^\/multiplayer\/lobby\/([^/]+)$/.exec(path)?.[1];
}

/** Only explicit match ids identify a game. A room code can be reused. */
export function bookmarkedGame(
  path: string,
  query: string,
): string | undefined {
  const id = lobbyPageId(path);
  if (!id) return undefined;
  if (!query) return isValidUUID(id) ? id : undefined;
  const entry = readHomeEntry(query);
  return entry?.matchId && !entry.code && isValidUUID(entry.matchId)
    ? entry.matchId
    : undefined;
}

const gameQuery = (game: IDoorGame) =>
  '?game=' + encodeURIComponent(game.matchId);

/** Naming the match prevents a reused code from looping back to the question. */
export function confirmedBattlePage(game: IDoorGame): string {
  return (
    doorGamePage(game) +
    (game.campaignId || game.roomCode === game.matchId ? '' : gameQuery(game))
  );
}

/**
 * What a guest with a session may send for this game. For a battle the API
 * list is the code lookup alone; the battle itself runs over the socket. A
 * co-op campaign adds what homeDoorCampaign.ts lists.
 */
export function allowedDoorRoute(
  method: string | undefined,
  target: string | undefined,
  game: IDoorGame,
  playerId: string,
): DoorRoute | null {
  const plain = plainTarget(target);
  if (!plain) return null;
  const { raw, path, query } = plain;
  const get = method === 'GET';
  const read = get || method === 'HEAD';
  const campaign = game.campaignId
    ? { ...game, campaignId: game.campaignId }
    : null;
  if (isApiRequestTarget(target)) {
    if (raw !== path) return null;
    if (method === 'POST' && query === '' && path === '/api/door/identity')
      return 'identity';
    if (method === 'POST' && query === '' && path === '/api/door/pass')
      return 'pass';
    if (get && query === '' && path === '/api/door/game') return 'game';
    if (get && query === '' && isRecordPath(path)) return 'record';
    if (campaign)
      return isCampaignRequest(method, path, query, campaign, playerId)
        ? 'app'
        : null;
    return get &&
      query === '' &&
      path === `/api/multiplayer/invites/${game.roomCode}`
      ? 'invite'
      : null;
  }
  if (read && PUBLIC_FILE.test(path)) return 'app';
  if (raw !== path || !read) return null;
  if (campaign && isCampaignPage(path, query, campaign)) return 'app';
  if (!campaign && target === confirmedBattlePage(game)) return 'app';
  const code = lobbyPageId(path);
  const former =
    !campaign &&
    get &&
    game.roomCode === game.matchId &&
    !!code &&
    parseRoomCode(code) === code;
  // A previously confirmed link can outlive the original listener.
  if (former && query) {
    if (query === gameQuery(game)) return 'home';
    // Ordinary lobbies get a UUID at creation. A scanned code belongs only at root.
    if (bookmarkedGame(path, query)) return 'check-battle';
  }
  if (query !== '') return null;
  if (path === '/' || path === '/multiplayer') return 'home';
  if (campaign) return path === '/gameplay/campaigns' ? 'home' : null;
  return former || path === doorGamePage(game) ? 'bookmark' : null;
}

/** Headers Next or a proxy gives meaning to; a guest's are dropped. */
const INTERNAL_HEADER = /^(x-|rsc$|next-|forwarded$)/;
/** The one `x-` header a page sends: which campaign rules it can read. */
const RULES_HEADER = LIFECYCLE_RULES_REQUEST_HEADER.toLowerCase();

/**
 * The door has judged Host and Origin by its own rule, which the app's
 * same-host rule would refuse. The app is asked as this computer asks it.
 */
export function askAsThisComputer(req: IncomingMessage, game: IDoorGame): void {
  for (const header of Object.keys(req.headers))
    if (INTERNAL_HEADER.test(header) && header !== RULES_HEADER)
      delete req.headers[header];
  req.headers.host = '127.0.0.1';
  if (req.headers.origin) req.headers.origin = 'http://127.0.0.1';
  req.headers[DOOR_GUEST_HEADER] = encodeURIComponent(game.campaignId ?? '');
}
