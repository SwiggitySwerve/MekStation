/**
 * Row 2.3.20: the award saves of a day must not lose an award or move its
 * `earnedAt`, whatever order the server's responses arrive in.
 *
 * Since #3497 `persistPilotAwards` sent one un-awaited `updatePilot` per pilot,
 * and each one reloaded the whole pilot list after its PUT. With two pilots
 * granted in one day, the first pilot's reload could be answered from a server
 * that had not stored the second pilot's award yet, and replace the vault
 * (the authoritative `IPilot.awards`) with that stale list.
 *
 * The processor and stores here are the real ones. Pilot requests go to the
 * real Pages Router handlers over the real `PilotService` / `PilotRepository`
 * on an in-memory SQLite database. Each request is held: the test chooses when
 * the server handles it (which fixes what a GET sees) and, separately, when
 * its response reaches the client. No sleeps: an award PUT's abort timeout
 * is a controller the test fires itself.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot';

import { getDayPipeline, _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import {
  autoAwardsProcessor,
  persistDayAwardGrants,
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from '@/lib/campaign/processors';
import pilotByIdHandler from '@/pages/api/pilots/[id]';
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
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotAwardSavesForTests } from '@/stores/usePilotStore.api';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotType } from '@/types/pilot/PilotInterfaces';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const JUNE_1 = new Date('3025-06-01T00:00:00Z');
const JULY_1 = new Date('3025-07-01T00:00:00Z');

const rosterEntry = (pilotId: string): ICampaignRosterEntry => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 10,
  campaignMissions: 0,
  hireDate: new Date('3020-01-01T00:00:00Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
});

function createVaultPilot(name: string): string {
  const result = getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  });
  if (!result.success || !result.id) throw new Error(result.error);
  return result.id;
}

const serverPilot = (pilotId: string): IPilot | null =>
  getPilotRepository().getById(pilotId);

const vaultPilot = (pilotId: string): IPilot | undefined =>
  usePilotStore.getState().pilots.find((p) => p.id === pilotId);

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  } as unknown as Response;
}

async function callPilotHandler(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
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
interface HeldRequest {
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
  const id = /^\/api\/pilots\/([^/]+)$/.exec(request.path)?.[1] ?? '';
  return callPilotHandler(
    pilotByIdHandler,
    request.method,
    { id },
    request.body,
  );
}

/**
 * Hold every pilot request until the test serves and answers it; answer
 * campaign saves at once. Returns the list of held requests, in send order.
 */
function holdPilotRequests(): HeldRequest[] {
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
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** The server handles the request now; its response is kept for later. */
async function serve(request: HeldRequest): Promise<Response> {
  request.served ??= await routePilotRequest(request);
  return request.served;
}

/** The response reaches the client (served now if it was not already). */
async function answer(request: HeldRequest): Promise<void> {
  const response = await serve(request);
  request.done = true;
  request.settle(response);
  await flush();
}

const open = (held: HeldRequest[], method: string): HeldRequest[] =>
  held.filter((r) => !r.done && r.method === method);

/** The pilot's oldest award PUT still waiting for its response. */
function openPut(held: HeldRequest[], pilotId: string): HeldRequest {
  const put = open(held, 'PUT').find(
    (r) => r.path === `/api/pilots/${pilotId}`,
  );
  if (!put) throw new Error(`expected an open PUT for pilot ${pilotId}`);
  return put;
}

/**
 * Answer the open requests newest first, until none is left: a later save
 * for a pilot is handled by the server before an earlier one.
 */
async function drainNewestFirst(held: HeldRequest[]): Promise<void> {
  await flush();
  for (
    let r = held.findLast((h) => !h.done);
    r;
    r = held.findLast((h) => !h.done)
  ) {
    await answer(r);
  }
}

/** The request never gets a response: no drain answers it. */
function hang(held: HeldRequest[], request: HeldRequest): void {
  held.splice(held.indexOf(request), 1);
}

/** Abort timeouts the store asked for, in order: each is ours to fire. */
function controlAbortTimeouts(): { ms: number; controller: AbortController }[] {
  const timeouts: { ms: number; controller: AbortController }[] = [];
  jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    const controller = new AbortController();
    timeouts.push({ ms, controller });
    return controller.signal;
  });
  return timeouts;
}

/** Answer every open request in send order until none is left. */
async function drain(held: HeldRequest[]): Promise<void> {
  await flush();
  for (let r = held.find((h) => !h.done); r; r = held.find((h) => !h.done)) {
    await answer(r);
  }
}

function currentCampaign(store: ReturnType<typeof getCampaignStore>) {
  const { campaign } = store.getState();
  if (!campaign) throw new Error('expected a campaign in the store');
  return campaign;
}

function resetWorld(): void {
  jest.restoreAllMocks();
  resetCampaignStore();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({ pilots: [], error: null });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  clientSafeStorage.removeItem('campaign-store');
  resetPilotAwardSavesForTests();
}

/**
 * A single-player campaign on 1 June whose two vault pilots both qualify for
 * monthly kill awards, with only the real awards processor registered.
 */
function buildWorld() {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotIds = [createVaultPilot('Alpha'), createVaultPilot('Bravo')];
  const held = holdPilotRequests();
  const store = getCampaignStore();
  store.getState().createCampaign('Award Race Co.', 'mercenary');
  const campaign = currentCampaign(store);
  store.setState({
    campaign: {
      ...campaign,
      currentDate: JUNE_1,
      options: {
        ...campaign.options,
        autoAwardConfig: createDefaultAutoAwardConfig(),
      },
    },
  });
  useCampaignRosterStore.getState().initRoster(campaign.id);
  for (const id of pilotIds) {
    useCampaignRosterStore.getState().addPilot(rosterEntry(id));
  }
  usePilotStore.setState({
    pilots: pilotIds.map((id) => {
      const pilot = serverPilot(id);
      if (!pilot) throw new Error(`expected pilot ${id} in SQLite`);
      return pilot;
    }),
  });
  registerBuiltinProcessors();
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
  pipeline.register(autoAwardsProcessor);
  return { store, held, pilotIds };
}

type Awards = Record<string, { earnedAt: string; count: number }>;

/** awardId -> its earnedAt and how many entries carry that id. */
function awardsOf(pilot: IPilot | null | undefined): Awards {
  const out: Awards = {};
  for (const a of pilot?.awards ?? []) {
    out[a.awardId] = {
      earnedAt: out[a.awardId]?.earnedAt ?? a.earnedAt,
      count: (out[a.awardId]?.count ?? 0) + 1,
    };
  }
  return out;
}

/** Advance 1 June; returns what the vault granted each pilot in memory. */
async function grantJune(
  store: ReturnType<typeof getCampaignStore>,
  pilotIds: readonly string[],
): Promise<Record<string, Awards>> {
  expect(store.getState().advanceDay()).not.toBeNull();
  await flush();
  const granted: Record<string, Awards> = {};
  for (const id of pilotIds) {
    granted[id] = awardsOf(vaultPilot(id));
    expect(Object.keys(granted[id]).length).toBeGreaterThan(0);
  }
  return granted;
}

/**
 * Advance 1 July with every pilot's kills raised, so each gains new kill
 * awards while its June saves may still be in flight (as a 30-day advance
 * from 31 May would). Returns what the vault holds for each pilot.
 */
async function grantJuly(
  store: ReturnType<typeof getCampaignStore>,
  pilotIds: readonly string[],
  june: Record<string, Awards>,
): Promise<Record<string, Awards>> {
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(
      new Map(pilotIds.map((id) => [id, { campaignKills: 1000 }])),
    );
  store.setState({
    campaign: { ...currentCampaign(store), currentDate: JULY_1 },
  });
  expect(store.getState().advanceDay()).not.toBeNull();
  await flush();
  const july: Record<string, Awards> = {};
  for (const id of pilotIds) {
    july[id] = awardsOf(vaultPilot(id));
    expect(Object.keys(july[id]).length).toBeGreaterThan(
      Object.keys(june[id]).length,
    );
    expect(july[id]).toEqual(expect.objectContaining(june[id]));
  }
  return july;
}

/**
 * The race of row 2.3.20, `first` pilot's save answered first:
 * 1. the first pilot's PUT lands and is answered; it sends a list reload;
 * 2. the server answers that reload before the second PUT lands, so the
 *    list it returns lacks the second pilot's award; the response is held;
 * 3. the second PUT lands and is answered, and so is its own reload;
 * 4. the stale reload from step 2 reaches the client last.
 * Steps that need a reload are skipped when the client sent none.
 */
async function raceSaves(
  held: HeldRequest[],
  first: string,
  second: string,
): Promise<void> {
  await answer(openPut(held, first));
  const staleReload = open(held, 'GET')[0];
  if (staleReload) await serve(staleReload);
  await answer(openPut(held, second));
  for (const reload of open(held, 'GET')) {
    if (reload !== staleReload) await answer(reload);
  }
  if (staleReload) await answer(staleReload);
  await drain(held);
}

describe('row 2.3.20: pilot award saves under out-of-order responses', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    ['first pilot answered first', 0],
    ['second pilot answered first', 1],
  ])(
    '(a) no award is dropped from the vault or SQLite: %s',
    async (_label, firstIndex) => {
      const { store, held, pilotIds } = buildWorld();
      const granted = await grantJune(store, pilotIds);
      expect(open(held, 'PUT').map((r) => r.path)).toEqual(
        pilotIds.map((id) => `/api/pilots/${id}`),
      );

      await raceSaves(held, pilotIds[firstIndex], pilotIds[1 - firstIndex]);

      for (const id of pilotIds) {
        expect({ id, vault: awardsOf(vaultPilot(id)) }).toEqual({
          id,
          vault: granted[id],
        });
        expect({ id, sqlite: awardsOf(serverPilot(id)) }).toEqual({
          id,
          sqlite: granted[id],
        });
      }
    },
  );

  it('(b) an award granted in June keeps its June earnedAt after the July tick', async () => {
    const { store, held, pilotIds } = buildWorld();
    const granted = await grantJune(store, pilotIds);
    await raceSaves(held, pilotIds[0], pilotIds[1]);

    store.setState({
      campaign: { ...currentCampaign(store), currentDate: JULY_1 },
    });
    expect(store.getState().advanceDay()).not.toBeNull();
    await drain(held);

    for (const id of pilotIds) {
      expect({ id, vault: awardsOf(vaultPilot(id)) }).toEqual({
        id,
        vault: granted[id],
      });
      expect({ id, sqlite: awardsOf(serverPilot(id)) }).toEqual({
        id,
        sqlite: granted[id],
      });
    }
  });

  it('a failed award PUT keeps the award in the vault, and the next persist stores it', async () => {
    const { store, held, pilotIds } = buildWorld();
    const [first, second] = pilotIds;
    const granted = await grantJune(store, pilotIds);

    // The first save lands and its reload (if any) is answered before the
    // second save is handled; then the second save fails in the network.
    await answer(openPut(held, first));
    for (const reload of open(held, 'GET')) await answer(reload);
    const failed = openPut(held, second);
    failed.done = true;
    failed.fail(new TypeError('Failed to fetch'));
    await drain(held);

    expect(awardsOf(vaultPilot(second))).toEqual(granted[second]);
    expect(awardsOf(serverPilot(second))).toEqual({});
    expect(usePilotStore.getState().error).toBe('Failed to fetch');

    // No retry: the award reaches SQLite with the next persist of that
    // pilot, which carries the whole vault awards array.
    persistDayAwardGrants([
      {
        type: 'award_granted',
        description: 'retry',
        severity: 'info',
        data: { personId: second },
      },
    ]);
    await drain(held);
    expect(awardsOf(serverPilot(second))).toEqual(granted[second]);
    expect(awardsOf(vaultPilot(second))).toEqual(granted[second]);
    expect(awardsOf(serverPilot(first))).toEqual(granted[first]);
  });

  it('two award saves for one pilot, the older handled last, leave SQLite with the newer list', async () => {
    const { store, held, pilotIds } = buildWorld();
    const june = await grantJune(store, pilotIds);
    const july = await grantJuly(store, pilotIds, june);

    await drainNewestFirst(held);

    for (const id of pilotIds) {
      expect({ id, vault: awardsOf(vaultPilot(id)) }).toEqual({
        id,
        vault: july[id],
      });
      expect({ id, sqlite: awardsOf(serverPilot(id)) }).toEqual({
        id,
        sqlite: july[id],
      });
    }
  });

  it('an award PUT that never answers is aborted after 15 s, and the next save for that pilot lands', async () => {
    const timeouts = controlAbortTimeouts();
    const { store, held, pilotIds } = buildWorld();
    const [hungPilot, otherPilot] = pilotIds;
    const june = await grantJune(store, pilotIds);

    const hungPut = openPut(held, hungPilot);
    hang(held, hungPut);
    await drain(held);
    const july = await grantJuly(store, pilotIds, june);
    await drain(held);

    // The bound expires: the store's abort timeout for the hung PUT fires.
    timeouts
      .find((t) => t.controller.signal === hungPut.signal)
      ?.controller.abort(new DOMException('signal timed out', 'TimeoutError'));
    await drain(held);

    const hungPilotPuts = held.filter(
      (r) => r.method === 'PUT' && r.path === `/api/pilots/${hungPilot}`,
    );
    expect({ laterSavesSent: hungPilotPuts.length }).toEqual({
      laterSavesSent: 1,
    });
    expect(timeouts.map((t) => t.ms)).toEqual(timeouts.map(() => 15_000));
    for (const id of [hungPilot, otherPilot]) {
      expect({ id, vault: awardsOf(vaultPilot(id)) }).toEqual({
        id,
        vault: july[id],
      });
      expect({ id, sqlite: awardsOf(serverPilot(id)) }).toEqual({
        id,
        sqlite: july[id],
      });
    }
  });

  it('resetPilotAwardSavesForTests drops a hung save, so the next save for that pilot goes out at once', async () => {
    controlAbortTimeouts();
    const { store, held, pilotIds } = buildWorld();
    const [hungPilot] = pilotIds;
    const june = await grantJune(store, pilotIds);

    // A save left unanswered at the end of one test must not hold the next
    // test's saves for that pilot behind it until the 15 s bound.
    hang(held, openPut(held, hungPilot));
    await drain(held);
    resetPilotAwardSavesForTests();
    const july = await grantJuly(store, pilotIds, june);

    const sentAtOnce = open(held, 'PUT').filter(
      (r) => r.path === `/api/pilots/${hungPilot}`,
    );
    expect({ sentAtOnce: sentAtOnce.length }).toEqual({ sentAtOnce: 1 });
    await drain(held);
    expect(awardsOf(serverPilot(hungPilot))).toEqual(july[hungPilot]);
  });

  it('a queued award save carries no awards of a later day that is then rolled back', async () => {
    const { store, held, pilotIds } = buildWorld();
    const [pilot, other] = pilotIds;
    const june = await grantJune(store, pilotIds);

    // June stood and its PUTs are in flight. A second save for `pilot`
    // queues behind its June PUT.
    persistDayAwardGrants([
      {
        type: 'award_granted',
        description: 'again',
        severity: 'info',
        data: { personId: pilot },
      },
    ]);
    await flush();
    const junePut = openPut(held, pilot);
    await answer(openPut(held, other));

    // July is computed and written to the vault, then waits on an async
    // campaign save, as a co-op day waits on the host.
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(
        new Map(pilotIds.map((id) => [id, { campaignKills: 1000 }])),
      );
    store.setState({
      campaign: { ...currentCampaign(store), currentDate: JULY_1 },
    });
    let refuse: (result: {
      committed: false;
      reason: string;
    }) => void = () => {};
    store.setState({
      saveCampaign: () =>
        new Promise((resolve) => {
          refuse = resolve;
        }),
    });
    const pending = store.getState().advanceDay();
    await flush();
    expect(Object.keys(awardsOf(vaultPilot(pilot))).length).toBeGreaterThan(
      Object.keys(june[pilot]).length,
    );

    // The June PUT is answered while July is uncommitted, so the queued
    // save goes out now.
    await answer(junePut);
    const queued = open(held, 'PUT').find(
      (r) => r.path === `/api/pilots/${pilot}`,
    );
    if (!queued?.body) throw new Error('expected the queued award PUT');
    const queuedIds = (
      JSON.parse(queued.body) as { awards: { awardId: string }[] }
    ).awards.map((a) => a.awardId);

    refuse({ committed: false, reason: 'refused' });
    await pending;
    await drain(held);

    expect({ queuedPutIds: [...new Set(queuedIds)].sort() }).toEqual({
      queuedPutIds: Object.keys(june[pilot]).sort(),
    });
    expect({ vault: awardsOf(vaultPilot(pilot)) }).toEqual({
      vault: june[pilot],
    });
    expect({ sqlite: awardsOf(serverPilot(pilot)) }).toEqual({
      sqlite: june[pilot],
    });
  });
});
