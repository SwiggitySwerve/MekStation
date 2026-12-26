/**
 * This computer's side of a friend's home door (homeDoor.ts): join with the
 * code, then ask for the guest's token, the game and its record.
 */

import type { ClientRequest, IncomingMessage } from 'node:http';
import type { z } from 'zod';

import { request as httpRequest, type RequestOptions } from 'node:http';

import type {
  DoorRecordAnswer,
  IDoorGameInfo,
} from '@/lib/multiplayer/homeDoorGame';

import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import {
  BATTLE_STARTED,
  DIFFERENT_GAME,
  RETURN_TO_GAME,
} from '@/lib/multiplayer/homeDoorGame';

import { welcomePath } from '../homeDoorWelcome';
import { campaignRecordSchema, type ICampaignRecord } from './campaignCopy';
import { isDoorAddress, type IDoorAddress } from './doorAddress';
import {
  gameSchema,
  identitySchema,
  passSchema,
  recordSchema,
  type IDoorIdentity,
} from './doorAnswers';

export type { IDoorIdentity } from './doorAnswers';

// The door names its cookie after the match, so the session kept here is the
// whole `name=value` pair.
const SESSION = /^mekstation_door_session[\w-]{0,200}=[\w-]{1,128}$/;
const TIMEOUT_MS = 10_000;
const SMALL = 64 * 1024;
const RECORD_PAGE = 8 * 1024 * 1024;
const CAMPAIGN = 32 * 1024 * 1024;

const PROBLEMS = {
  'wrong-code':
    'That code is not right. Read the code on the host’s screen again.',
  // The door answers 429 for both, so they cannot be told apart.
  blocked:
    'The host is not letting you in: too many wrong codes were tried, or no more players can join.',
  started: BATTLE_STARTED,
  'different-game': DIFFERENT_GAME,
  'bad-name': 'Type a name of up to 64 characters.',
  'not-joined':
    'The host did not let you in. Join again with the code on their screen.',
  'not-a-door': 'That address did not answer like a MekStation home door.',
  unreachable:
    'The host could not be reached. Check the address, that their home network connection is on, and that their firewall lets MekStation through.',
};

export type DoorProblem = keyof typeof PROBLEMS;

export interface IDoorRefusal {
  readonly kind: 'refused';
  readonly reason: DoorProblem;
  /** A sentence the page can show. */
  readonly message: string;
}

export type DoorJoin =
  | { readonly kind: 'joined'; readonly session: string }
  | IDoorRefusal;

export type DoorReply<T> =
  | { readonly kind: 'answer'; readonly value: T }
  | IDoorRefusal;

/** `request` of node:http, as far as this client uses it. */
export type DoorRequest = (
  options: RequestOptions,
  onResponse: (res: IncomingMessage) => void,
) => ClientRequest;

export interface IDoorClientOptions extends IDoorAddress {
  /** What earlier joins returned, one for each game, to come back to a seat. */
  readonly sessions?: readonly string[];
  /** Replaced only by tests, whose server listens on loopback. */
  readonly request?: DoorRequest;
  /** Replaced only by tests. The limit for one whole exchange. */
  readonly timeoutMs?: number;
}

export interface IDoorClient {
  join(form: {
    code: string;
    name: string;
    returnMatchId?: string;
  }): Promise<DoorJoin>;
  identity(): Promise<DoorReply<IDoorIdentity>>;
  game(): Promise<DoorReply<IDoorGameInfo>>;
  /** The address that opens the game in this friend's browser, once. */
  wayIn(matchId: string): Promise<DoorReply<string>>;
  record(matchId: string, from: number): Promise<DoorReply<DoorRecordAnswer>>;
  /** The campaign's record as a guest may read it. */
  campaign(campaignId: string): Promise<DoorReply<ICampaignRecord>>;
}

interface IAnswer {
  readonly status: number;
  readonly cookies: readonly string[];
  readonly body: string;
}

/** The refusal for this problem, with its sentence. */
function refused(reason: DoorProblem): IDoorRefusal {
  return { kind: 'refused', reason, message: PROBLEMS[reason] };
}

/** What a join answer means; only a 303 that sets a session is a seat. */
function joinResult({ status, cookies }: IAnswer): DoorJoin {
  if (status === 401) return refused('wrong-code');
  if (status === 429) return refused('blocked');
  if (status === 400) return refused('bad-name');
  if (status === 412) return refused('different-game');
  if (status === 409) return refused('started');
  const session = cookies
    .map((cookie) => cookie.split(';')[0] ?? '')
    .find((pair) => SESSION.test(pair));
  return status === 303 && session
    ? { kind: 'joined', session }
    : refused('not-a-door');
}

/** A 200 whose JSON fits the schema; a 403 is the door not knowing us. */
function jsonResult<T>(
  { status, body }: IAnswer,
  schema: z.ZodType<T>,
): DoorReply<T> {
  if (status === 403) return refused('not-joined');
  if (status !== 200) return refused('not-a-door');
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refused('not-a-door');
  }
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { kind: 'answer', value: parsed.data }
    : refused('not-a-door');
}

/** A client for one door. Throws for an address that must not be dialled. */
export function createDoorClient(options: IDoorClientOptions): IDoorClient {
  const { host, port, timeoutMs = TIMEOUT_MS } = options;
  if (!isDoorAddress(options))
    throw new Error('Not a home network door address.');
  const dial: DoorRequest = options.request ?? httpRequest;
  let sessions = (options.sessions ?? []).filter((pair) => SESSION.test(pair));

  /**
   * One exchange on its own connection. A redirect is returned, never
   * followed. An answer over the limit or out of time is dropped.
   */
  function send(
    method: 'GET' | 'POST',
    path: string,
    limit: number,
    form?: string,
    extra: Readonly<Record<string, string>> = {},
  ): Promise<IAnswer | IDoorRefusal> {
    return new Promise((resolve) => {
      const lost = (): void => resolve(refused('unreachable'));
      const headers: Record<string, string> = {
        ...extra,
        Host: `${host}:${port}`,
      };
      if (sessions.length > 0) headers.Cookie = sessions.join('; ');
      if (form !== undefined) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        headers['Content-Length'] = String(Buffer.byteLength(form));
      }
      const signal = AbortSignal.timeout(timeoutMs);
      const req = dial(
        { host, port, method, path, headers, agent: false, signal },
        (res) => {
          const chunks: Buffer[] = [];
          let length = 0;
          res.on('data', (chunk: Buffer) => {
            length += chunk.length;
            if (length <= limit) return void chunks.push(chunk);
            resolve(refused('not-a-door'));
            req.destroy();
          });
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              cookies: res.headers['set-cookie'] ?? [],
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          res.on('error', lost);
          res.on('close', lost);
        },
      );
      req.on('error', lost);
      req.end(form);
    });
  }

  /** One exchange that answers JSON. */
  async function ask<T>(
    method: 'GET' | 'POST',
    path: string,
    schema: z.ZodType<T>,
    limit = SMALL,
    extra?: Readonly<Record<string, string>>,
  ): Promise<DoorReply<T>> {
    const answer = await send(method, path, limit, undefined, extra);
    return 'kind' in answer ? answer : jsonResult(answer, schema);
  }

  return {
    async join({ code, name, returnMatchId }) {
      const form = new URLSearchParams({ code, name });
      // Older hosts ignore extra fields on /door. A separate endpoint makes
      // them refuse a saved return rather than join whichever game is open.
      if (returnMatchId !== undefined) form.set('returnMatchId', returnMatchId);
      const path = returnMatchId === undefined ? '/door' : RETURN_TO_GAME;
      const answer = await send('POST', path, SMALL, form.toString());
      if ('kind' in answer) return answer;
      const result = joinResult(answer);
      if (result.kind === 'joined') sessions = [result.session];
      return result;
    },

    identity: () => ask('POST', '/api/door/identity', identitySchema),

    game: () => ask('GET', '/api/door/game', gameSchema),

    async wayIn(matchId) {
      const reply = await ask('POST', '/api/door/pass', passSchema);
      return reply.kind === 'answer'
        ? {
            kind: 'answer',
            value: `http://${host}:${port}${welcomePath(reply.value.pass, matchId)}`,
          }
        : reply;
    },

    record: (matchId, from) =>
      ask(
        'GET',
        `/api/door/record/${encodeURIComponent(matchId)}/${from}`,
        recordSchema,
        RECORD_PAGE,
      ),

    campaign: (campaignId) =>
      ask(
        'GET',
        `/api/campaigns/${encodeURIComponent(campaignId)}`,
        campaignRecordSchema,
        CAMPAIGN,
        // The campaign route answers only a reader that names its rules.
        lifecycleRulesRequestHeaders(),
      ),
  };
}
