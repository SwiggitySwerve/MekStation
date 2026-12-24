/**
 * The home door: a second listener, closed until the host opens it for one
 * battle or co-op campaign, that lets a friend on the same home network play it,
 * or shares a design with a link (homeDoorDesignPage.ts). The app's own loopback listener and its same-host rule are not changed by it.
 *
 * It binds one private IPv4 address of this computer. Without a session it
 * answers only the code form; with one, only what homeDoorPolicy.ts lists.
 */

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { InMemoryHomeGuestBook } from '@/lib/multiplayer/server/homeGuestBook';
import { readCredentialProtocol } from '@/lib/multiplayer/socketCredentialProtocol';
import { LIFECYCLE_RULES_REQUEST_HEADER } from '@/types/campaign/ContractLifecycleRules';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';
import { logger } from '@/utils/logger';

import { DOOR_GUEST_HEADER } from './homeDoorCampaign';
import { seatCookies, sessionOf } from './homeDoorCookies';
import { answerDesign } from './homeDoorDesignPage';
import { createDesignShelf } from './homeDoorDesigns';
import { createDoorGuests, type IDoorGuests } from './homeDoorGuests';
import {
  writeEntryPage,
  writeNoGame,
  writeRefusal,
  writeWayIn,
} from './homeDoorPages';
import {
  allowedDoorRoute,
  doorGamePage,
  doorHeadersOk,
  listHomeAddresses,
  plainTarget,
  sameSubnet,
  type IDoorGame,
  type IHomeAddress,
} from './homeDoorPolicy';
import { doorGameInfo, doorRecord, isGameBattle } from './homeDoorRecord';
import { setHomeDoor, type IHomeDoor } from './homeDoorRegistry';

export type { IHomeDoor } from './homeDoorRegistry';

const MAX_BODY_BYTES = 1024;
const TOO_MANY_TRIES = 'Too many wrong codes were tried.';
/** Headers Next or a proxy gives meaning to; a guest's are dropped. */
const INTERNAL_HEADER = /^(x-|rsc$|next-|forwarded$)/;
/** The one `x-` header a page sends: which campaign rules it can read. */
const RULES_HEADER = LIFECYCLE_RULES_REQUEST_HEADER.toLowerCase();

export interface IHomeDoorOptions {
  /** The door's port. */
  readonly port: number;
  /** What the app's own listener does with an HTTP request. */
  readonly handleRequest: (
    req: IncomingMessage,
    res: ServerResponse,
  ) => Promise<void>;
  /** Join a checked upgrade to the match socket. */
  readonly acceptSocket: (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    matchId: string,
    wireToken: string,
  ) => void;
  /** Replaced only by tests, which bind loopback. */
  readonly listAddresses?: () => readonly IHomeAddress[];
  /** Replaced only by tests, to count tries from several addresses. */
  readonly peerAddress?: (req: IncomingMessage) => string | undefined;
}

interface IDoorSeats {
  readonly game: IDoorGame;
  readonly guests: IDoorGuests;
}

interface IOpenDoor {
  readonly server: Server;
  readonly bound: IHomeAddress;
  readonly port: number;
  /** Absent while the door is open only for designs. */
  readonly seats?: IDoorSeats;
  readonly sockets: Set<Socket>;
  /** Player ids with a live match socket, one entry for each socket. */
  readonly playing: Map<Duplex, string>;
}

/** The body as text, or null when it is too long. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += (chunk as Buffer).length;
    if (length > MAX_BODY_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

/**
 * A campaign guest's token carries no scope: the routes that answer for a
 * campaign's battles refuse a scoped one. The door only takes it for this game.
 */
function tokenScope(game: IDoorGame) {
  return game.campaignId
    ? undefined
    : ({ kind: 'match', id: game.matchId } as const);
}

function redirect(
  res: ServerResponse,
  location: string,
  cookies: readonly string[] = [],
): void {
  res.writeHead(303, {
    Location: location,
    'Cache-Control': 'no-store',
    ...(cookies.length > 0 ? { 'Set-Cookie': [...cookies] } : {}),
  });
  res.end();
}

/**
 * The match a socket asks for, or null. The only names taken are `matchId`
 * (the client repeats it) and `playerId`, spelled plainly with this guest's
 * id, and `channel=campaign` for a campaign's session. So there is no dice
 * seed, and no match but the battle, the session, or a battle of the session.
 */
async function socketMatch(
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

/**
 * The door has judged Host and Origin by its own rule, which the app's
 * same-host rule would refuse. The app is asked as this computer asks it.
 */
function askAsThisComputer(req: IncomingMessage, game: IDoorGame): void {
  for (const header of Object.keys(req.headers))
    if (INTERNAL_HEADER.test(header) && header !== RULES_HEADER)
      delete req.headers[header];
  req.headers.host = '127.0.0.1';
  if (req.headers.origin) req.headers.origin = 'http://127.0.0.1';
  req.headers[DOOR_GUEST_HEADER] = encodeURIComponent(game.campaignId ?? '');
}

function refuseUpgrade(socket: Duplex, status: string): void {
  logger.warn(`[home-door] refused upgrade: ${status}`);
  // Destroyed, not only ended: a peer that never closes would keep its place.
  socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\n\r\n`, () =>
    socket.destroy(),
  );
}

export function createHomeDoor(options: IHomeDoorOptions): IHomeDoor {
  const listAddresses =
    options.listAddresses ?? (() => listHomeAddresses(networkInterfaces()));
  const peerAddress =
    options.peerAddress ?? ((req) => req.socket.remoteAddress);
  let door: IOpenDoor | null = null;
  let closedBecause: string | undefined;
  let opening = false;
  let shelf = createDesignShelf();

  /** Peer, Host, Origin and fetch site: the checks before anything is read. */
  function fromHome(at: IOpenDoor, req: IncomingMessage): boolean {
    return (
      sameSubnet(req.socket.remoteAddress, at.bound) &&
      doorHeadersOk(req, `${at.bound.address}:${at.port}`)
    );
  }

  /**
   * As `fromHome`, for a link opened from another site: a pass or a design's
   * token is a secret of the same worth as the code.
   */
  function linkFromHome(at: IOpenDoor, req: IncomingMessage): boolean {
    const headers = { ...req.headers, 'sec-fetch-site': undefined };
    const { rawHeaders, socket } = req;
    return (
      sameSubnet(socket.remoteAddress, at.bound) &&
      doorHeadersOk({ headers, rawHeaders }, `${at.bound.address}:${at.port}`)
    );
  }

  async function join(
    { game, guests }: IDoorSeats,
    req: IncomingMessage,
    res: ServerResponse,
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
    const name = TokenIssueBodySchema.shape.displayName.safeParse(
      form.get('name') ?? '',
    );
    if (!name.success || name.data === undefined)
      return writeEntryPage(res, 400, 'Type a name of up to 64 characters.');
    const verdict = guests.tryCode(
      form.get('code') ?? '',
      peerAddress(req) ?? '',
    );
    if (verdict === 'close-door') {
      writeEntryPage(res, 401, 'The door is now closed. Ask the host.');
      await close(TOO_MANY_TRIES);
      return;
    }
    if (verdict === 'blocked')
      return writeEntryPage(res, 429, 'Too many wrong codes from here.');
    if (verdict === 'wrong')
      return writeEntryPage(res, 401, 'That code is not right.');
    const admitted = await guests.admit(name.data, sessionOf(req, game));
    if (!admitted) return writeEntryPage(res, 429, 'No more players can join.');
    redirect(res, doorGamePage(game), seatCookies(game, admitted.session));
  }

  /** A friend's own MekStation joined and sends their browser on, once. */
  function enter(
    { game, guests }: IDoorSeats,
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

  async function handle(
    at: IOpenDoor,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const target = plainTarget(req.url);
    const { seats } = at;
    const isGet = req.method === 'GET';
    if (isGet && target && linkFromHome(at, req)) {
      if (target.path.startsWith('/design/'))
        return answerDesign(shelf, res, target);
      if (seats && target.path === '/door/enter')
        return enter(seats, res, target.query);
    }
    if (!fromHome(at, req)) return writeRefusal(res);
    if (!seats)
      return isGet && target?.path === '/'
        ? writeNoGame(res)
        : writeRefusal(res);
    const { game, guests } = seats;
    const session = sessionOf(req, game);
    const guest = guests.guestOf(session);
    if (target?.path === '/door' && req.method === 'POST')
      return join(seats, req, res);
    if (!guest || !session) {
      return target?.path === '/' && isGet
        ? writeEntryPage(res, 200)
        : writeRefusal(res);
    }
    const route = allowedDoorRoute(req.method, req.url, game, guest.playerId);
    if (route === 'home') return redirect(res, doorGamePage(game));
    if (route === 'identity') {
      const { token, expiresAt } = guests.token(guest, tokenScope(game));
      return writeJson(res, 200, {
        token,
        expiresAt,
        playerId: guest.playerId,
        displayName: guest.displayName,
        publicKey: guest.publicKey,
        ...game,
      });
    }
    if (route === 'pass')
      return writeJson(res, 200, { pass: guests.pass(session) });
    if (route === 'game') return writeJson(res, 200, await doorGameInfo(game));
    const record =
      route === 'record' && target ? await doorRecord(target.path, game) : null;
    if (record) return writeJson(res, 200, record);
    if (route !== 'app') {
      logger.warn(`[home-door] refused ${req.method} ${req.url}`);
      return writeRefusal(res);
    }
    askAsThisComputer(req, game);
    await options.handleRequest(req, res);
  }

  async function upgrade(
    at: IOpenDoor,
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    socket.on('error', () => socket.destroy());
    const { seats } = at;
    const guest = seats?.guests.guestOf(sessionOf(req, seats.game));
    const matchId =
      seats && guest && fromHome(at, req)
        ? await socketMatch(req.url, seats.game, guest)
        : null;
    if (!seats || !guest || !matchId)
      return refuseUpgrade(socket, '403 Forbidden');
    const wire = readCredentialProtocol(req.headers['sec-websocket-protocol']);
    const token = wire ? decodeTokenFromWire(wire) : null;
    const verdict = token
      ? await verifyPlayerToken(token, Date.now(), tokenScope(seats.game))
      : null;
    // A valid token of anyone else, the host included, is not this session's.
    if (!wire || !verdict?.ok || verdict.playerId !== guest.playerId)
      return refuseUpgrade(socket, '401 Unauthorized');
    if (door !== at) return void socket.destroy();
    at.playing.set(socket, guest.playerId);
    socket.on('close', () => at.playing.delete(socket));
    options.acceptSocket(req, socket, head, matchId, wire);
  }

  function listen(at: IOpenDoor): Promise<number> {
    const { server } = at;
    server.on('request', (req, res) => {
      void handle(at, req, res).catch((error) => {
        logger.error('[home-door] request failed', error);
        res.destroy();
      });
    });
    server.on('upgrade', (req, socket, head) => {
      void upgrade(at, req, socket, head).catch((error) => {
        logger.error('[home-door] upgrade failed', error);
        socket.destroy();
      });
    });
    server.on('connection', (socket) => {
      at.sockets.add(socket);
      socket.on('close', () => at.sockets.delete(socket));
    });
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: at.bound.address, port: options.port }, () => {
        server.off('error', reject);
        const address = server.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
  }

  /** Stop listening and drop everyone. */
  async function shut(reason?: string): Promise<void> {
    const at = door;
    if (!at) return;
    door = null;
    closedBecause = reason;
    const closed = new Promise((resolve) => at.server.close(resolve));
    at.sockets.forEach((socket) => socket.destroy());
    await closed;
    logger.info(`[home-door] closed${reason ? `: ${reason}` : ''}`);
  }

  /** Turned off: the links end too. */
  async function close(reason?: string): Promise<void> {
    shelf = createDesignShelf();
    await shut(reason);
  }

  /** Listen at `address`, for a game or only for designs. */
  async function openAt(
    address: string,
    game?: IDoorGame,
  ): ReturnType<IHomeDoor['open']> {
    const bound = listAddresses().find((entry) => entry.address === address);
    if (!bound)
      return { ok: false, error: 'That is not a home network address.' };
    if (opening) return { ok: false, error: 'The door is being opened.' };
    opening = true;
    try {
      await shut();
      const book =
        getDefaultMatchStore().homeGuests ?? new InMemoryHomeGuestBook();
      const at: IOpenDoor = {
        server: createServer({
          headersTimeout: 10_000,
          requestTimeout: 30_000,
        }),
        bound,
        port: options.port,
        seats: game && {
          game,
          guests: createDoorGuests({ matchId: game.matchId, book }),
        },
        sockets: new Set(),
        playing: new Map(),
      };
      at.server.maxConnections = 128;
      const port = await listen(at);
      door = Object.assign(at, { port });
      closedBecause = undefined;
      logger.info(`[home-door] open on ${bound.name} ${address}:${port}`);
      return { ok: true };
    } catch (error) {
      logger.error('[home-door] could not listen', error);
      shelf = createDesignShelf();
      return { ok: false, error: `Port ${options.port} is not free.` };
    } finally {
      opening = false;
    }
  }

  return {
    addresses: () =>
      listAddresses().map(({ name, address }) => ({ name, address })),

    status() {
      if (!door) {
        return { open: false, ...(closedBecause ? { closedBecause } : {}) };
      }
      const playing = new Set(door.playing.values());
      const url = `http://${door.bound.address}:${door.port}`;
      const { game, guests } = door.seats ?? {};
      return {
        open: true,
        address: door.bound.address,
        port: door.port,
        url,
        code: guests?.code ?? '',
        matchId: game?.matchId ?? '',
        roomCode: game?.roomCode ?? '',
        guests: (guests?.all() ?? []).map(({ displayName, playerId }) => ({
          displayName,
          connected: playing.has(playerId),
        })),
        designs: shelf.list().map(({ token, ...design }) => ({
          ...design,
          url: `${url}/design/${token}`,
        })),
      };
    },

    open: ({ address, ...game }) => openAt(address, game),

    async share(design, address) {
      if (!door) {
        const opened = await openAt(address);
        if (!opened.ok) return opened;
      }
      return shelf.put(design)
        ? { ok: true }
        : { ok: false, error: 'Stop sharing another design first.' };
    },

    async unshare(unitId) {
      shelf.remove(unitId);
      if (door && !door.seats && shelf.list().length === 0) await close();
    },

    close: () => close(),
  };
}

/** Make the door of this process and leave it where the API route finds it. */
export function attachHomeDoor(options: IHomeDoorOptions): IHomeDoor {
  const door = createHomeDoor(options);
  setHomeDoor(door);
  return door;
}
