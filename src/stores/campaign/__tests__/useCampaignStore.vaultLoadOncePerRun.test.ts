/**
 * Row 2.3.84 (review DN2 on #3592): a multi-day advance tries the pilot vault
 * load at most once. Each day of Advance Week or Month used to load again
 * after a failed load, so a pilot API that never answers held the clock lock
 * for one 15 s abort per day (PILOT_REQUEST_TIMEOUT_MS, usePilotStore.api.ts).
 *
 * - One GET per run, whether the API fails at once or hangs until the abort.
 *   No day passes then.
 * - A run the player starts without the pilot records sends none: every day
 *   stands, the battle stays queued, and its error is toasted once.
 * - A later, separate advance tries the load again.
 * - A load that succeeds on day 1 applies the battle once.
 *
 * Same world as useCampaignStore.vaultNotLoaded.test.ts: the real stores, day
 * commit, post-battle processor and pilot handlers. The abort timeout is the
 * store's own, fired by the test (controlAbortTimeouts). No sleeps.
 */

import { toast } from '@/components/shared/Toast';
import {
  controlAbortTimeouts,
  drain,
  flush,
  jsonResponse,
  open,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';

import {
  BATTLE,
  buildBattleWorld,
  pilotPuts,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const DAY_MS = 24 * 60 * 60 * 1000;

const missions = (pilotId: string): number | undefined =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)
    ?.campaignMissions;

const recordIds = (pilotId: string) => ({
  vault: (vaultPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
  sqlite: (serverPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
});

const gets = (held: HeldRequest[]): HeldRequest[] =>
  held.filter((r) => r.method === 'GET');

const vaultErrorToasts = (): unknown[] =>
  jest
    .mocked(toast)
    .mock.calls.filter(([options]) => /pilot vault/i.test(options.message));

/** The battle queued for the vault pilot, on a page where the vault never loaded. */
async function buildUnloadedWorld() {
  const world = await buildBattleWorld('single');
  usePilotStore.setState({ pilots: [], vaultLoaded: false });
  jest.mocked(toast).mockClear();
  return world;
}

/** Answer every pilot list GET still open with a 500: the API is down. */
async function failOpenGets(held: HeldRequest[]): Promise<void> {
  await flush();
  for (const get of open(held, 'GET')) {
    get.done = true;
    get.settle(jsonResponse(500, { error: 'pilot API down' }));
    await flush();
  }
}

/** Track whether a pending result has settled, without awaiting it. */
function track<T>(pending: T | PromiseLike<T>): {
  settled: boolean;
  value?: T;
} {
  const state: { settled: boolean; value?: T } = { settled: false };
  void Promise.resolve(pending).then((value) => {
    state.settled = true;
    state.value = value;
  });
  return state;
}

function expectQueuedWithError(
  store: Awaited<ReturnType<typeof buildUnloadedWorld>>['store'],
  pilotId: string,
  held: HeldRequest[],
): void {
  const state = store.getState();
  expect(state.pendingBattleOutcomes.map((o) => o.matchId)).toEqual([BATTLE]);
  expect(state.processedBattleIds).not.toContain(BATTLE);
  expect(state.outcomeApplyErrors[BATTLE]).toMatch(/pilot vault/i);
  expect(missions(pilotId)).toBe(0);
  expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
  expect(pilotPuts(held, pilotId)).toEqual([]);
  expect(vaultErrorToasts()).toHaveLength(1);
}

describe('2.3.84: a multi-day advance tries the vault load once', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('a failing pilot API: Advance Week sends one GET and no day passes', async () => {
    const { store, held } = await buildUnloadedWorld();
    const before = store.getState().campaign;

    const pending = store.getState().advanceDays(7);
    await failOpenGets(held);
    expect(await pending).toBeNull();

    expect(gets(held)).toHaveLength(1);
    expect(store.getState().campaign).toBe(before);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
  });

  it('without the pilot records, as the player chose: Advance Week sends no GET, all 7 days stand, the battle stays queued with one error', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();
    const start = store.getState().campaign!.currentDate.getTime();

    const reports = await store.getState().advanceDays(7, true);
    await drain(held);

    expect(gets(held)).toHaveLength(0);
    expect(reports).toHaveLength(7);
    expect(store.getState().campaign!.currentDate.getTime()).toBe(
      start + 7 * DAY_MS,
    );
    expect(store.getState().dayAdvanceInFlight).toBe(false);
    expectQueuedWithError(store, pilotId, held);
  });

  it('a pilot API that never answers: Advance Week ends once the one GET hits its 15 s abort', async () => {
    const timeouts = controlAbortTimeouts();
    const { store, held } = await buildUnloadedWorld();
    const before = store.getState().campaign;

    const run = track(store.getState().advanceDays(7));
    await flush();

    // Waiting on the one GET, which never answers.
    expect(gets(held)).toHaveLength(1);
    expect(run.settled).toBe(false);

    // The bound passes: every abort timeout the store asked for fires. The
    // GET aborts, and the week ends before its first day.
    for (const { controller } of timeouts) {
      controller.abort(
        new DOMException('The operation timed out.', 'TimeoutError'),
      );
    }
    await flush();
    await flush();

    expect(run.settled).toBe(true);
    // The bound is the store's 15 s pilot request timeout, on that GET.
    expect(timeouts.map((t) => t.ms)).toEqual([15_000]);
    expect(gets(held)[0].signal).toBe(timeouts[0].controller.signal);
    expect(gets(held)).toHaveLength(1);
    expect(open(held, 'GET')).toEqual([]);
    expect(run.value).toBeNull();
    expect(store.getState().campaign).toBe(before);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
  });

  it('a later, separate advance tries the load again, and applies the battle once it loads', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();
    const failed = store.getState().advanceDays(7);
    await failOpenGets(held);
    expect(await failed).toBeNull();
    await drain(held);
    expect(gets(held)).toHaveLength(1);

    const next = store.getState().advanceDays(7);
    await drain(held);
    expect(await next).toHaveLength(7);
    await drain(held);

    expect(gets(held)).toHaveLength(2);
    expect(missions(pilotId)).toBe(1);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(store.getState().outcomeApplyErrors[BATTLE]).toBeUndefined();
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it('a load that succeeds on day 1 applies the battle once across the week', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();

    const pending = store.getState().advanceDays(7);
    await drain(held);
    expect(await pending).toHaveLength(7);
    await drain(held);

    expect(gets(held)).toHaveLength(1);
    expect(missions(pilotId)).toBe(1);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(store.getState().processedBattleIds).toContain(BATTLE);
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
    expect(vaultErrorToasts()).toEqual([]);
  });

  it('a single day after a failure tries the load again', async () => {
    const { store, held } = await buildUnloadedWorld();

    for (let day = 1; day <= 2; day += 1) {
      const pending = store.getState().advanceDay();
      await failOpenGets(held);
      expect(await pending).toBeNull();
      expect(gets(held)).toHaveLength(day);
    }
  });
});
