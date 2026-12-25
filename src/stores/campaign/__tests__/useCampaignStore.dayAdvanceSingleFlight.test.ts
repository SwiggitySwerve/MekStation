/**
 * K13 PR1: one day advance at a time, and no local advance on a guest mirror.
 *
 * A co-op day waits for its save. A second call made meanwhile would run the
 * day pipeline again over stores the first run has already changed, so it is
 * refused; and a campaign opened meanwhile is not touched by the answer.
 */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import { getDayPipeline, _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('@/components/shared/Toast') as {
  toast: jest.Mock;
};

const MATCH_ID = 'match-k13-day';
const DAY_MS = 24 * 60 * 60 * 1000;

interface IFakeServer {
  record: SerializedCampaign | null;
  /** Called as each save arrives. */
  onSave?: () => void;
  /** While set, a request waits until the test lets it through. */
  holds?: 'PUT' | 'GET';
  /** Let the waiting requests through; `false` makes them fail. */
  readonly waiting: ((isAnswered: boolean) => void)[];
  puts: number;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** The item route: GET the record, PUT with the version compare-and-swap. */
function stubServer(server: IFakeServer): void {
  global.fetch = jest.fn(
    async (_url: unknown, init?: { method?: string; body?: string }) => {
      const method = init?.method === 'PUT' ? 'PUT' : 'GET';
      if (method === 'PUT') {
        server.puts += 1;
        server.onSave?.();
      }
      if (server.holds === method) {
        const isAnswered = await new Promise<boolean>((resolve) =>
          server.waiting.push(resolve),
        );
        if (!isAnswered) throw new TypeError('Failed to fetch');
      }
      if (method === 'PUT') {
        const body = JSON.parse(init?.body ?? '{}') as {
          envelope: SerializedCampaign;
          baseVersion: number;
        };
        const current = server.record?.version ?? 0;
        if (body.baseVersion !== current) {
          return jsonResponse(409, {
            kind: 'conflict',
            current: server.record,
          });
        }
        server.record = { ...body.envelope, version: current + 1 };
        return jsonResponse(200, server.record);
      }
      return server.record
        ? jsonResponse(200, server.record)
        : jsonResponse(404, {});
    },
  ) as unknown as typeof fetch;
}

function resetWorld(): void {
  uninstallCampaignPersistenceWiring();
  jest.useRealTimers();
  jest.restoreAllMocks();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  _resetCampaignSyncTransportsForTest();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  clientSafeStorage.removeItem('campaign-store');
  toast.mockClear();
}

const toastMessages = (): string[] =>
  toast.mock.calls.map((call) => (call[0] as { message: string }).message);

const dayMs = (): number =>
  getCampaignStore().getState().campaign?.currentDate.getTime() ?? NaN;

/** Wait until the server holds a request. */
async function heldRequest(server: IFakeServer): Promise<void> {
  while (server.waiting.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

/** A saved co-op host campaign whose next save is answered on command. */
async function coopHostCampaign() {
  const store = getCampaignStore();
  store.getState().createCampaign('K13 Day Co.', 'mercenary', undefined, {
    coopSession: createHostCoopSession('ROOM13', MATCH_ID),
  });
  const server: IFakeServer = { record: null, waiting: [], puts: 0 };
  stubServer(server);
  installCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().markDirty();
  await useCampaignPersistenceStore.getState().saveCampaign();
  server.puts = 0;
  server.holds = 'PUT';
  return { store, server };
}

beforeAll(loadStarMap);

describe('K13 single-flight day advance', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(T1) a second advanceDay while the save is out returns null and the pipeline runs once', async () => {
    const { store, server } = await coopHostCampaign();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    const start = dayMs();

    const first = store.getState().advanceDay();
    const second = store.getState().advanceDay();
    await heldRequest(server);

    expect(second).toBeNull();
    expect(store.getState().dayAdvanceInFlight).toBe(true);
    expect(server.puts).toBe(1);
    expect(
      toastMessages().filter((m) => /already advancing/i.test(m)),
    ).toHaveLength(1);

    server.waiting[0](true);
    const report = await first;

    expect(report).not.toBeNull();
    expect(processDay).toHaveBeenCalledTimes(1);
    expect(dayMs()).toBe(start + DAY_MS);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
  });

  it('(T2) the flag clears after success, a lost save and a throwing pipeline', async () => {
    const { store, server } = await coopHostCampaign();

    const ok = store.getState().advanceDay();
    await heldRequest(server);
    server.waiting[0](true);
    expect(await ok).not.toBeNull();
    expect(store.getState().dayAdvanceInFlight).toBe(false);

    server.waiting.length = 0;
    const lost = store.getState().advanceDay();
    await heldRequest(server);
    server.waiting[0](false);
    expect(await lost).toBeNull();
    expect(store.getState().dayAdvanceInFlight).toBe(false);

    resetWorld();
    const local = getCampaignStore();
    local.getState().createCampaign('K13 Solo Co.', 'mercenary');
    jest.spyOn(getDayPipeline(), 'processDay').mockImplementation(() => {
      throw new Error('pipeline exploded');
    });
    // A throw in the day is rolled back and reported, not propagated.
    expect(local.getState().advanceDay()).toBeNull();
    expect(local.getState().dayAdvanceInFlight).toBe(false);
  });

  it('(T3) advanceDays holds the lock across every day of the run', async () => {
    const { store, server } = await coopHostCampaign();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    server.holds = undefined;
    const raced: unknown[] = [];
    const flagAtSave: boolean[] = [];
    server.onSave = () => {
      flagAtSave.push(store.getState().dayAdvanceInFlight);
      raced.push(store.getState().advanceDay());
    };

    const reports = await store.getState().advanceDays(2);

    expect(reports).toHaveLength(2);
    expect(flagAtSave).toEqual([true]);
    expect(raced).toEqual([null]);
    expect(processDay).toHaveBeenCalledTimes(2);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
  });

  it('(T4) travel shares the lock with day advance', () => {
    const store = getCampaignStore();
    store.getState().createCampaign('K13 Travel Co.', 'mercenary');
    store.setState({ dayAdvanceInFlight: true });
    const before = store.getState().campaign;

    expect(store.getState().travelToSystem('anywhere')).toBe(false);

    expect(store.getState().campaign).toBe(before);
    expect(
      toastMessages().filter((m) => /already advancing/i.test(m)),
    ).toHaveLength(1);
  });
});

describe('K13 switching campaigns while a day is saved', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    ['its save is out', false],
    ['the record is read after the answer was lost', true],
  ])(
    '(T7) switching while %s leaves the new campaign alone',
    async (_when, isAnswerLost) => {
      const { store, server } = await coopHostCampaign();
      const processDay = jest.spyOn(getDayPipeline(), 'processDay');
      const original = store.getState().campaign!;
      const pending = store.getState().advanceDay();
      await heldRequest(server);
      if (isAnswerLost) {
        server.holds = 'GET';
        server.waiting.splice(0)[0](false);
        await heldRequest(server);
      }

      store.getState().switchCampaign({
        ...original,
        id: 'other-campaign',
        coopSession: undefined,
      });
      const switched = store.getState().campaign;
      server.holds = undefined;
      server.waiting[0](true);
      await pending;

      expect(store.getState().campaign).toBe(switched);
      expect(switched?.currentDate).toBe(original.currentDate);
      expect(processDay).toHaveBeenCalledTimes(1);
      expect(server.puts).toBe(1);
      expect(store.getState().dayAdvanceInFlight).toBe(false);
    },
  );
});

describe('K13 guest advance', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(T8) a guest mirror refuses to advance, says so and runs nothing', () => {
    const store = getCampaignStore();
    store.getState().createCampaign('K13 Guest Co.', 'mercenary');
    const campaign = store.getState().campaign!;
    store.setState({
      campaign: {
        ...campaign,
        coopSession: createGuestCoopSession(MATCH_ID, 'ROOM13'),
      },
    });
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    const before = store.getState().campaign;

    expect(store.getState().advanceDay()).toBeNull();
    expect(store.getState().advanceDays(3)).toBeNull();

    expect(processDay).not.toHaveBeenCalled();
    expect(store.getState().campaign).toBe(before);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
    expect(toastMessages()).toContain('Only the host can advance the day.');
  });
});

it('says so and stays usable when the browser storage is full', async () => {
  const store = getCampaignStore();
  store.getState().createCampaign('Full Storage Co.', 'mercenary');
  const day = () => store.getState().campaign!.currentDate.getTime();
  const start = day();
  toast.mockClear();
  const full = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new DOMException('exceeded the quota', 'QuotaExceededError');
    });

  let report: unknown;
  try {
    report = await store.getState().advanceDay();
  } finally {
    full.mockRestore();
  }

  expect(report).toBeNull();
  expect(day()).toBe(start);
  expect(store.getState().dayAdvanceInFlight).toBe(false);
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringMatching(/storage is full.*Nothing was lost/),
    }),
  );
  expect(await store.getState().advanceDay()).not.toBeNull();
  expect(day()).toBe(start + DAY_MS);
});
