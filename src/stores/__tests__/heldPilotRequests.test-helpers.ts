/**
 * Test-only harness for pilot store races: pilot requests go to the real
 * Pages Router handlers over the real `PilotService` / `PilotRepository`
 * (on whatever SQLite database the test initialised). Each request is held:
 * the test chooses when the server handles it (which fixes what a GET sees)
 * and, separately, when its response reaches the client. No sleeps.
 */

import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { IPilot } from '@/types/pilot';

import pilotByIdHandler from '@/pages/api/pilots/[id]';
import buyEdgeHandler from '@/pages/api/pilots/[id]/buy-edge';
import improveGunneryHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import improvePilotingHandler from '@/pages/api/pilots/[id]/improve-piloting';
import learnTradeHandler from '@/pages/api/pilots/[id]/learn-trade';
import purchaseAbilityHandler from '@/pages/api/pilots/[id]/purchase-ability';
import trainCommandSkillHandler from '@/pages/api/pilots/[id]/train-command-skill';
import trainTradeSkillHandler from '@/pages/api/pilots/[id]/train-trade-skill';
import campaignRosterHandler from '@/pages/api/pilots/campaign-roster';
import pilotsHandler from '@/pages/api/pilots/index';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { PilotType } from '@/types/pilot/PilotInterfaces';

const ACTIONS: Readonly<Record<string, NextApiHandler | undefined>> = {
  'buy-edge': buyEdgeHandler,
  'improve-gunnery': improveGunneryHandler,
  'improve-piloting': improvePilotingHandler,
  'learn-trade': learnTradeHandler,
  'purchase-ability': purchaseAbilityHandler,
  'train-command-skill': trainCommandSkillHandler,
  'train-trade-skill': trainTradeSkillHandler,
};

export function createVaultPilot(name: string): string {
  const result = getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  });
  if (!result.success || !result.id) throw new Error(result.error);
  return result.id;
}

export const serverPilot = (pilotId: string): IPilot | null =>
  getPilotRepository().getById(pilotId);

export const vaultPilot = (pilotId: string): IPilot | undefined =>
  usePilotStore.getState().pilots.find((p) => p.id === pilotId);

export function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  } as unknown as Response;
}

type PilotHandler = (req: NextApiRequest, res: NextApiResponse) => unknown;

/** Run a real Pages Router pilot handler in-process. */
export async function callPilotHandler(
  handler: PilotHandler,
  method: string,
  query: Record<string, string>,
  body: string | undefined,
): Promise<Response> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: method as RequestMethod,
    query,
    body: body ? (JSON.parse(body) as Record<string, unknown>) : undefined,
  });
  await handler(req, res);
  const raw = res._getData() as unknown;
  return jsonResponse(
    res._getStatusCode(),
    typeof raw === 'string' && raw.length > 0 ? JSON.parse(raw) : raw,
  );
}

/** A pilot request the client sent and the test has not answered yet. */
export interface HeldRequest {
  readonly method: string;
  readonly path: string;
  readonly body: string | undefined;
  readonly signal: AbortSignal | undefined;
  served: Response | null;
  settle: (response: Response) => void;
  fail: (error: Error) => void;
  done: boolean;
}

function routePilotRequest(request: HeldRequest): Promise<Response> {
  if (request.path === '/api/pilots') {
    return callPilotHandler(pilotsHandler, request.method, {}, request.body);
  }
  if (request.path === '/api/pilots/campaign-roster') {
    return callPilotHandler(
      campaignRosterHandler,
      request.method,
      {},
      request.body,
    );
  }
  const [, id = '', action] =
    /^\/api\/pilots\/([^/]+)(?:\/([a-z-]+))?$/.exec(request.path) ?? [];
  const handler: PilotHandler | undefined = action
    ? ACTIONS[action]
    : pilotByIdHandler;
  if (!handler) throw new Error(`no handler for ${request.path}`);
  return callPilotHandler(handler, request.method, { id }, request.body);
}

/**
 * Hold every pilot request until the test serves and answers it; answer
 * campaign saves at once. Returns the list of held requests, in send order.
 */
export function holdPilotRequests(): HeldRequest[] {
  const held: HeldRequest[] = [];
  global.fetch = jest.fn(
    (
      url: unknown,
      init?: { method?: string; body?: string; signal?: AbortSignal },
    ) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const path = String(url);
      if (path.startsWith('/api/campaigns/') && method === 'PUT') {
        const body = JSON.parse(init?.body ?? '{}') as {
          envelope: Record<string, unknown>;
        };
        return Promise.resolve(jsonResponse(200, { ...body.envelope }));
      }
      if (!path.startsWith('/api/pilots')) {
        return Promise.resolve(jsonResponse(404, {}));
      }
      return new Promise<Response>((settle, fail) => {
        const request: HeldRequest = {
          method,
          path,
          body: init?.body,
          signal: init?.signal,
          served: null,
          settle,
          fail,
          done: false,
        };
        held.push(request);
        // Like fetch: an abort rejects the request with the signal's reason.
        init?.signal?.addEventListener('abort', () => {
          if (request.done) return;
          request.done = true;
          fail(init.signal?.reason as Error);
        });
      });
    },
  ) as unknown as typeof fetch;
  return held;
}

/** Let the client run until it is waiting on a held request again. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** The server handles the request now; its response is kept for later. */
export async function serve(request: HeldRequest): Promise<Response> {
  request.served ??= await routePilotRequest(request);
  return request.served;
}

/** The response reaches the client (served now if it was not already). */
export async function answer(request: HeldRequest): Promise<void> {
  const response = await serve(request);
  request.done = true;
  request.settle(response);
  await flush();
}

export const open = (held: HeldRequest[], method: string): HeldRequest[] =>
  held.filter((r) => !r.done && r.method === method);

/** The pilot's oldest PUT still waiting for its response. */
export function openPut(held: HeldRequest[], pilotId: string): HeldRequest {
  const put = open(held, 'PUT').find(
    (r) => r.path === `/api/pilots/${pilotId}`,
  );
  if (!put) throw new Error(`expected an open PUT for pilot ${pilotId}`);
  return put;
}

/** Abort timeouts the store asked for, in order: each is ours to fire. */
export function controlAbortTimeouts(): {
  ms: number;
  controller: AbortController;
}[] {
  const timeouts: { ms: number; controller: AbortController }[] = [];
  jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    const controller = new AbortController();
    timeouts.push({ ms, controller });
    return controller.signal;
  });
  return timeouts;
}

/** Answer every open request in send order until none is left. */
export async function drain(held: HeldRequest[]): Promise<void> {
  await flush();
  for (let r = held.find((h) => !h.done); r; r = held.find((h) => !h.done)) {
    await answer(r);
  }
}

export type Awards = Record<string, { earnedAt: string; count: number }>;

/** awardId -> its earnedAt and how many entries carry that id. */
export function awardsOf(pilot: IPilot | null | undefined): Awards {
  const out: Awards = {};
  for (const a of pilot?.awards ?? []) {
    out[a.awardId] = {
      earnedAt: out[a.awardId]?.earnedAt ?? a.earnedAt,
      count: (out[a.awardId]?.count ?? 0) + 1,
    };
  }
  return out;
}

/** Drops mocks, the pilot store, the pilot services and the database. */
export function resetPilotWorld(): void {
  jest.restoreAllMocks();
  usePilotStore.setState({ pilots: [], error: null, isLoading: false });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  resetPilotRequestsForTests();
}

/** One vault pilot on an in-memory database, with its requests held. */
export function buildOnePilotWorld() {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotId = createVaultPilot('Alpha');
  const held = holdPilotRequests();
  const pilot = serverPilot(pilotId);
  if (!pilot) throw new Error('expected pilot in SQLite');
  usePilotStore.setState({ pilots: [pilot] });
  return { held, pilotId };
}
