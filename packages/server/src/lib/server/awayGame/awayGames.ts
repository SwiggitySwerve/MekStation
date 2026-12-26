/**
 * The games this player joined on friends' computers: joining through the
 * door, sending the browser on, and keeping a copy of each battle's record
 * while the friend's computer answers. The battle itself is played in the
 * browser through the door; nothing here plays or gives orders.
 */

import type { IAwayCampaign } from '@/lib/multiplayer/awayCampaign';
import type { AwayGameState, IAwayGame } from '@/lib/multiplayer/awayGame';
import type { IDoorBuild, IDoorGameInfo } from '@/lib/multiplayer/homeDoorGame';

import { DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
import { logger } from '@/utils/logger';

import type { AwayGameBook, IAwayGameRow } from './awayGameBook';
import type { IDoorClient, IDoorClientOptions } from './doorClient';

import { SESSION_AGE_MS } from '../homeDoorCookies';
import { refuse, type AwayAnswer } from './awayAnswer';
import { readCampaignCopy } from './campaignCopy';
import {
  createDeviceRequests,
  type IDestination,
  type IDeviceRequests,
} from './deviceRequest';
import { parseDoorAddress } from './doorAddress';
import { createDoorClient } from './doorClient';
import { copyRecord, type IRecordStore } from './recordCopy';
import { compareBuilds } from './sameBuild';

const ASK_MS = 5000;
/** A campaign's record is asked for whole, so less often. */
const CAMPAIGN_ROUNDS = 4;
/** A computer that does not answer is asked less and less often. */
const SLOWEST_MS = 60_000;

export interface IAwayGamesOptions {
  readonly book: AwayGameBook;
  readonly store: IRecordStore;
  readonly build: IDoorBuild;
  /** Puts a complete battle in the Replay Library; false when it is not there. */
  readonly saveReplay: (matchId: string) => Promise<boolean>;
  /** Replaced only by tests. */
  readonly connect?: (options: IDoorClientOptions) => IDoorClient;
  readonly askMs?: number;
}

export type { AwayAnswer } from './awayAnswer';

export interface IAwayGames extends IDeviceRequests {
  /** Joins with the code, begins the copy and returns the game. */
  join(form: {
    readonly address: string;
    readonly code: string;
    readonly name: string;
    readonly returnMatchId?: string;
  }): Promise<AwayAnswer<IAwayGame>>;
  /** The address that opens a joined game in the browser, once. */
  wayIn(matchId: string): Promise<AwayAnswer<string>>;
  list(): readonly IAwayGame[];
  /** The kept copy of a campaign, or null. */
  campaign(matchId: string): IAwayCampaign | null;
  /** Goes on with the games that were not finished when the server stopped. */
  resume(): void;
  stop(): void;
}

interface IFollowed {
  row: IAwayGameRow;
  door: IDoorClient;
  state: AwayGameState;
  /** Battles in the Replay Library. */
  readonly saved: Set<string>;
  /** Battles that are complete here but not in the library yet. */
  readonly unsaved: Set<string>;
  buildNotice: string | null;
  recordNotice: string | null;
  campaignNotice: string | null;
  /** Rounds until the campaign's record is asked for again. */
  campaignIn: number;
  timer?: NodeJS.Timeout;
  wait: number;
}

const NOT_SAVED =
  'The battle is here, but could not be put in your Replay Library yet. It is tried again by itself.';

export function createAwayGames(options: IAwayGamesOptions): IAwayGames {
  const { book, store, build, saveReplay, askMs = ASK_MS } = options;
  const connect = options.connect ?? createDoorClient;
  const followed = new Map<string, IFollowed>();

  function view(row: IAwayGameRow): IAwayGame {
    const game = followed.get(row.matchId);
    return {
      matchId: row.matchId,
      kind: row.kind,
      address: `${row.host}:${row.port}`,
      displayName: row.displayName,
      joinedAt: row.joinedAt,
      state: row.finishedAt ? 'finished' : (game?.state ?? 'away'),
      savedBattles: game?.saved.size ?? 0,
      campaignKeptAt: book.campaignKeptAt(row.matchId),
      notice:
        game?.recordNotice ?? game?.campaignNotice ?? game?.buildNotice ?? null,
    };
  }

  /** Keeps the campaign's record every few rounds; a refusal is only told. */
  async function copyCampaign(
    game: IFollowed,
    campaignId: string,
  ): Promise<void> {
    game.campaignIn -= 1;
    if (game.campaignIn > 0) return;
    const answer = await game.door.campaign(campaignId);
    game.campaignIn = CAMPAIGN_ROUNDS;
    if (answer.kind === 'answer' && answer.value.campaignId === campaignId) {
      book.keepCampaign(game.row.matchId, JSON.stringify(answer.value));
      game.campaignNotice = null;
    } else {
      game.campaignNotice = 'The campaign could not be copied.';
    }
  }

  /** Tries to save a complete battle; the next round tries again if it fails. */
  async function save(game: IFollowed, matchId: string): Promise<boolean> {
    const done = await saveReplay(matchId);
    if (done) {
      game.unsaved.delete(matchId);
      game.saved.add(matchId);
    } else game.unsaved.add(matchId);
    return done;
  }

  /** Notes that nothing more will come once the single battle is saved. */
  function finish(game: IFollowed): boolean {
    const { row, saved } = game;
    if (row.kind !== 'battle' || !saved.has(row.matchId)) return false;
    game.state = 'finished';
    book.finish(row.matchId);
    return true;
  }

  /** Copies what is new. */
  async function copyAll(game: IFollowed, info: IDoorGameInfo): Promise<void> {
    const { row, door, saved } = game;
    const signer = row.recordKey;
    if (!signer || info.recordKey !== signer) {
      game.recordNotice = signer
        ? 'Another computer answers at this address, so no copy is kept.'
        : 'The host keeps no signed record, so there is no copy.';
      return;
    }
    let notice: string | null = null;
    for (const matchId of info.battles) {
      if (saved.has(matchId)) continue;
      const step = await copyRecord(matchId, {
        door,
        store,
        book,
        signer,
        keptFrom: `${row.host}:${row.port}`,
      });
      if (step.kind === 'refused') throw new Error(step.reason);
      notice ??= step.notice;
      if (step.finished && !(await save(game, matchId))) notice = NOT_SAVED;
    }
    game.recordNotice = notice;
    if (info.campaignId) await copyCampaign(game, info.campaignId);
  }

  /** One round. Returns whether to ask again. */
  async function ask(game: IFollowed): Promise<boolean> {
    // A complete battle needs no answer from the host any more.
    for (const matchId of game.unsaved)
      if (await save(game, matchId)) game.recordNotice = null;
    if (finish(game)) return false;
    // A pause can last a week. Only the session's lifetime limits retries.
    const expiresAt = Date.parse(game.row.joinedAt) + SESSION_AGE_MS;
    if (
      !game.row.session ||
      !Number.isFinite(expiresAt) ||
      Date.now() >= expiresAt
    ) {
      game.state = 'needs-code';
      return false;
    }
    const info = await game.door.game();
    if (info.kind === 'refused' && info.reason !== 'not-joined')
      throw new Error(info.reason);
    // The host may later reopen this game on the same door.
    if (info.kind === 'refused' || info.value.matchId !== game.row.matchId) {
      game.state = 'needs-code';
      game.wait = SLOWEST_MS;
      return true;
    }
    game.buildNotice = compareBuilds(info.value.build, build);
    await copyAll(game, info.value);
    game.wait = askMs;
    game.state = 'following';
    return !finish(game);
  }

  function follow(game: IFollowed): void {
    const current = (): boolean => followed.get(game.row.matchId) === game;
    const round = async (): Promise<void> => {
      let again: boolean;
      try {
        again = await ask(game);
      } catch (error) {
        logger.debug(`[away-game] ${game.row.host} did not answer`, error);
        game.state = 'away';
        game.wait = Math.min(game.wait * 2, SLOWEST_MS);
        again = true;
      }
      if (!again || !current()) return;
      game.timer = setTimeout(() => void round(), game.wait);
      // The server may stop while a friend's game is still followed.
      game.timer.unref();
    };
    clearTimeout(followed.get(game.row.matchId)?.timer);
    followed.set(game.row.matchId, game);
    void round();
  }

  const start = (row: IAwayGameRow, door: IDoorClient): void =>
    follow({
      row,
      door,
      state: 'following',
      saved: new Set(),
      unsaved: new Set(),
      buildNotice: null,
      recordNotice: null,
      campaignNotice: null,
      campaignIn: 0,
      wait: askMs,
    });

  function visit(
    address: string,
    returnMatchId?: string,
  ): AwayAnswer<IDestination> {
    const at = parseDoorAddress(address);
    if (!at)
      return refuse(
        'Type the address on the host’s screen, such as 192.168.1.20:3816.',
      );
    const sessions = book
      .all()
      .filter(
        (row) =>
          row.host === at.host &&
          row.port === at.port &&
          (returnMatchId === undefined || row.matchId === returnMatchId),
      )
      .slice(0, 8)
      .map((row) => row.session);
    const door = connect({ ...at, sessions });
    return { ok: true, value: { at, door } };
  }

  async function keep(
    { at, door }: IDestination,
    session: string,
    expectedMatch?: string,
  ): Promise<AwayAnswer<IAwayGame>> {
    const info = await door.game();
    if (info.kind === 'refused') return refuse(info.message);
    const identity = await door.identity();
    if (identity.kind === 'refused') return refuse(identity.message);
    const { matchId, kind, recordKey } = info.value;
    if (
      (expectedMatch !== undefined && expectedMatch !== matchId) ||
      identity.value.matchId !== matchId
    )
      return refuse(DIFFERENT_GAME);
    book.keep({
      matchId,
      kind,
      ...at,
      session,
      recordKey,
      displayName: identity.value.displayName,
      joinedAt: new Date().toISOString(),
      finishedAt: null,
    });
    const row = book.find(matchId);
    if (!row) throw new Error('The joined game was not kept');
    start(row, door);
    return { ok: true, value: view(row) };
  }

  const devices = createDeviceRequests(visit, keep);

  return {
    request: devices.request,
    check: devices.check,

    async join({ address, code, name, returnMatchId }) {
      const destination = visit(address, returnMatchId);
      if (!destination.ok) return destination;
      const joined = await destination.value.door.join({
        code,
        name,
        returnMatchId,
      });
      if (joined.kind === 'refused') return refuse(joined.message);
      return keep(destination.value, joined.session, returnMatchId);
    },

    async wayIn(matchId) {
      const row = book.find(matchId);
      if (!row) return refuse('That game was not joined from here.');
      const door =
        followed.get(matchId)?.door ??
        connect({ host: row.host, port: row.port, sessions: [row.session] });
      const reply = await door.wayIn(matchId);
      return reply.kind === 'answer'
        ? { ok: true, value: reply.value }
        : refuse(reply.message);
    },

    list: () => book.all().map(view),

    campaign(matchId) {
      const copy = book.campaign(matchId);
      return copy ? readCampaignCopy(copy.recordJson, copy.keptAt) : null;
    },

    resume() {
      for (const row of book.all()) {
        if (row.finishedAt || followed.has(row.matchId)) continue;
        const { host, port, session } = row;
        start(row, connect({ host, port, sessions: [session] }));
      }
    },

    stop() {
      devices.clear();
      followed.forEach(({ timer }) => clearTimeout(timer));
      followed.clear();
    },
  };
}
