/**
 * The home door: a second listener, closed until the host opens it for one
 * battle or co-op campaign, that lets a friend on the same home network play it,
 * or shares a design with a link (homeDoorDesignPage.ts). The app's own loopback
 * listener and its same-host rule are not changed by it.
 *
 * It binds one private IPv4 address of this computer. Without a session it
 * answers only the code form; with one, only what homeDoorPolicy.ts lists.
 */

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

import { BATTLE_STARTED, RETURN_TO_GAME } from '@/lib/multiplayer/homeDoorGame';
import { readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { InMemoryHomeGuestBook } from '@/lib/multiplayer/server/homeGuestBook';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import {
  INVITE_NOT_FOUND,
  lobbyInvite,
} from '@/lib/multiplayer/server/lobbyInvite';
import { readCredentialProtocol } from '@/lib/multiplayer/socketCredentialProtocol';
import { LIFECYCLE_RULES_REQUEST_HEADER } from '@/types/campaign/ContractLifecycleRules';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';
import { logger } from '@/utils/logger';

import { listHomeAddresses, type IHomeAddress } from './homeAddresses';
import { DOOR_GUEST_HEADER } from './homeDoorCampaign';
import { hasOtherGame, ownsBookmark, sessionOf } from './homeDoorCookies';
import { answerDesign } from './homeDoorDesignPage';
import { createDesignShelf } from './homeDoorDesigns';
import { enter, join } from './homeDoorEntry';
import { watchGameOver } from './homeDoorGameOver';
import { createDoorGuests, type IDoorGuests } from './homeDoorGuests';
import { redirect, writeJson } from './homeDoorHttp';
import {
  writeBookmarkChoice,
  writeEntryPage,
  writeNoGame,
  writeRefusal,
} from './homeDoorPages';
import { returningGuest } from './homeDoorPlayers';
import {
  allowedDoorRoute,
  bookmarkedGame,
  confirmedBattlePage,
  doorGamePage,
  doorHeadersOk,
  plainTarget,
  sameSubnet,
  type IDoorGame,
} from './homeDoorPolicy';
import { doorGameInfo, doorRecord } from './homeDoorRecord';
import { setHomeDoor, type IHomeDoor } from './homeDoorRegistry';
import {
  homeBattleFile,
  previousNetwork,
  rememberHomeBattle,
} from './homeDoorResume';
import { refuseUpgrade, socketMatch } from './homeDoorSocket';

export type { IHomeDoor } from './homeDoorRegistry';

const GAME_OVER = 'The game is over, so others can no longer join.';
/** Headers Next or a proxy gives meaning to; a guest's are dropped. */
const INTERNAL_HEADER = /^(x-|rsc$|next-|forwarded$)/;
/** The one `x-` header a page sends: which campaign rules it can read. */
const RULES_HEADER = LIFECYCLE_RULES_REQUEST_HEADER.toLowerCase();

export interface IHomeDoorOptions {
  /** Local preference for the next launch, absent in a memory-only game. */
  readonly resumeFile?: string;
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
  readonly stopWatching: () => void;
}

interface IOpenDoor {
  readonly server: Server;
  readonly bound: IHomeAddress;
  readonly port: number;
  /** Absent while the door is open only for designs. */
  seats?: IDoorSeats;
  readonly sockets: Set<Socket>;
  /** Player ids with a live match socket, one entry for each socket. */
  readonly playing: Map<Duplex, string>;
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

export function createHomeDoor(options: IHomeDoorOptions): IHomeDoor {
  const { resumeFile } = options;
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

  async function handle(
    at: IOpenDoor,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const target = plainTarget(req.url);
    const { seats } = at;
    const isGet = req.method === 'GET';
    const entry =
      isGet && target?.path === '/' ? readHomeEntry(target.query) : null;
    if (isGet && target && linkFromHome(at, req)) {
      if (target.path.startsWith('/design/'))
        return answerDesign(shelf, res, target);
      if (seats && target.path === '/door/enter')
        return enter(seats, res, target.query);
      // A scanner can open the form from outside the site. It cannot
      // use this exception to read a session or choose a different game.
      if (seats && entry?.code && !fromHome(at, req))
        return writeEntryPage(
          res,
          200,
          '',
          entry.matchId && entry.matchId !== seats.game.matchId
            ? ''
            : entry.code,
          entry.matchId,
        );
    }
    if (!fromHome(at, req)) return writeRefusal(res);
    if (!seats)
      return isGet && target?.path === '/'
        ? writeNoGame(res)
        : writeRefusal(res);
    const { game, guests } = seats;
    const session = sessionOf(req, game);
    if (
      (target?.path === '/door' || target?.path === RETURN_TO_GAME) &&
      req.method === 'POST'
    )
      return join(
        seats,
        req,
        res,
        peerAddress(req) ?? '',
        close,
        target.path === RETURN_TO_GAME,
      );
    const guest = await returningGuest(seats, session);
    if (guest === 'not-playing') {
      // A visitor can leave this form open while the host changes games.
      const selected =
        entry?.matchId ??
        (isGet && target
          ? bookmarkedGame(target.path, target.query)
          : undefined);
      return writeEntryPage(
        res,
        409,
        BATTLE_STARTED,
        '',
        selected ?? game.matchId,
      );
    }
    if (!guest || !session) {
      return target?.path === '/' && isGet
        ? writeEntryPage(
            res,
            200,
            '',
            entry?.matchId && entry.matchId !== game.matchId ? '' : entry?.code,
            entry?.matchId,
          )
        : writeRefusal(res);
    }
    // Root links predate match-specific invitations. With multiple sessions
    // we cannot infer which game a saved code or a disconnected page meant.
    if (entry || (isGet && (req.url === '/' || req.url === '/multiplayer'))) {
      if (
        entry?.matchId
          ? entry.matchId !== game.matchId
          : hasOtherGame(req, game)
      )
        return writeBookmarkChoice(res, confirmedBattlePage(game));
      return redirect(
        res,
        entry?.matchId ? confirmedBattlePage(game) : doorGamePage(game),
      );
    }
    let route = allowedDoorRoute(req.method, req.url, game, guest.playerId);
    if (route === 'check-battle' && hasOtherGame(req, game))
      return writeBookmarkChoice(res, confirmedBattlePage(game));
    if (route === 'bookmark' && target) {
      if (!ownsBookmark(req, game, target.path))
        return writeBookmarkChoice(res, confirmedBattlePage(game));
      route = target.path === doorGamePage(game) ? 'app' : 'home';
    }
    if (route === 'home') return redirect(res, doorGamePage(game));
    if (route === 'invite') {
      const invite = await lobbyInvite(game.roomCode, game.matchId);
      return writeJson(res, invite ? 200 : 404, invite ?? INVITE_NOT_FOUND);
    }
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
    if (!seats || !fromHome(at, req))
      return refuseUpgrade(socket, '403 Forbidden');
    const session = sessionOf(req, seats.game);
    const guest = await returningGuest(seats, session);
    if (!guest || guest === 'not-playing')
      return refuseUpgrade(socket, '403 Forbidden');
    const matchId = await socketMatch(req.url, seats.game, guest);
    if (!matchId) return refuseUpgrade(socket, '403 Forbidden');
    const wire = readCredentialProtocol(req.headers['sec-websocket-protocol']);
    const token = wire ? decodeTokenFromWire(wire) : null;
    const verdict = token
      ? await verifyPlayerToken(token, Date.now(), tokenScope(seats.game))
      : null;
    // A valid token of anyone else, the host included, is not this session's.
    if (!wire || !verdict?.ok || verdict.playerId !== guest.playerId)
      return refuseUpgrade(socket, '401 Unauthorized');
    // A restarted server has the guest book but no in-memory player profiles.
    const { playerId, publicKey, displayName } = guest;
    await getDefaultPlayerStore().getOrCreatePlayer({
      playerId,
      publicKey,
      displayName,
    });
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
    at.seats?.stopWatching();
    closedBecause = reason;
    const closed = new Promise((resolve) => at.server.close(resolve));
    at.sockets.forEach((socket) => socket.destroy());
    await closed;
    logger.info(`[home-door] closed${reason ? `: ${reason}` : ''}`);
  }

  /** Turned off: the links end too. */
  async function close(reason?: string): Promise<void> {
    rememberHomeBattle(resumeFile);
    shelf = createDesignShelf();
    await shut(reason);
  }

  /** The game is over: only the shared designs stay. */
  function endGame(matchId: string): void {
    if (door?.seats?.game.matchId !== matchId) return;
    if (shelf.list().length === 0) return void close(GAME_OVER);
    rememberHomeBattle(resumeFile);
    door.seats = undefined;
    door.sockets.forEach((socket) => socket.destroy());
    logger.info('[home-door] the game is over; designs stay shared');
  }

  /** Listen on a checked local interface, for a game or only for designs. */
  async function openAt(
    bound: IHomeAddress | undefined,
    game?: IDoorGame,
  ): ReturnType<IHomeDoor['open']> {
    if (!bound)
      return { ok: false, error: 'That is not a home network address.' };
    if (opening) return { ok: false, error: 'The door is being opened.' };
    opening = true;
    let at: IOpenDoor | undefined;
    try {
      if (door) rememberHomeBattle(resumeFile);
      await shut();
      const book =
        getDefaultMatchStore().homeGuests ?? new InMemoryHomeGuestBook();
      at = {
        server: createServer({
          headersTimeout: 10_000,
          requestTimeout: 30_000,
        }),
        bound,
        port: options.port,
        seats: game && {
          game,
          guests: createDoorGuests({ matchId: game.matchId, book }),
          stopWatching: watchGameOver(game.matchId, () =>
            endGame(game.matchId),
          ),
        },
        sockets: new Set(),
        playing: new Map(),
      };
      at.server.maxConnections = 128;
      const port = await listen(at);
      door = Object.assign(at, { port });
      rememberHomeBattle(
        resumeFile,
        game && !game.campaignId
          ? { ...bound, matchId: game.matchId }
          : undefined,
      );
      closedBecause = undefined;
      logger.info(`[home-door] open on ${bound.name} ${bound.address}:${port}`);
      return { ok: true };
    } catch (error) {
      logger.error('[home-door] could not listen', error);
      at?.seats?.stopWatching();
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
          playerId,
          connected: playing.has(playerId),
        })),
        designs: shelf.list().map(({ token, ...design }) => ({
          ...design,
          url: `${url}/design/${token}`,
        })),
      };
    },

    async open(input) {
      if ('address' in input) {
        const { address, ...game } = input;
        return openAt(
          listAddresses().find((entry) => entry.address === address),
          game,
        );
      }
      const { matchId, roomCode } = input;
      // A second tab never replaces an open listener or changes its code.
      if (door?.seats?.game.matchId === matchId) return { ok: true };
      const bound = previousNetwork(resumeFile, matchId, listAddresses());
      if (door || !bound)
        return {
          ok: false,
          error:
            'The previous home connection is unavailable. Choose a network in the battle to let friends back in.',
        };
      return openAt(bound, { matchId, roomCode });
    },

    async share(design, address) {
      if (!door) {
        const opened = await openAt(
          listAddresses().find((entry) => entry.address === address),
        );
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
  const door = createHomeDoor({ resumeFile: homeBattleFile(), ...options });
  setHomeDoor(door);
  return door;
}
