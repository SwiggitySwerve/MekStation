/**
 * A co-op host has the campaign open in two windows. Only one of them may move
 * the clock at a time (hostClockTurn): the other waits, reads what was saved
 * and never applies the same day again.
 *
 * fetch is stubbed as a campaign server with one record and the
 * compare-and-swap of the item route.
 */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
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
import { createHostCoopSession } from '@/types/campaign/CoopSession';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('@/components/shared/Toast') as {
  toast: jest.Mock;
};

const MATCH_ID = 'match-u96-day';
const DAY_MS = 24 * 60 * 60 * 1000;

/** One thing the client did, in the order the server saw it. */
interface IStep {
  readonly step: string;
  readonly baseVersion?: number;
  readonly currentDate?: string;
}

/** The stubbed server's record and the ordered client traffic. */
interface IFakeServer {
  record: SerializedCampaign | null;
  readonly timeline: IStep[];
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Stubs fetch as the item route: GET the record, PUT with the version CAS. */
function stubServer(server: IFakeServer): void {
  global.fetch = jest.fn(
    async (_url: unknown, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(init.body ?? '{}') as {
          envelope: SerializedCampaign;
          baseVersion: number;
        };
        server.timeline.push({
          step: 'PUT',
          baseVersion: body.baseVersion,
          currentDate: body.envelope.body.currentDate,
        });
        const current = server.record?.version ?? 0;
        if (body.baseVersion !== current) {
          return jsonResponse(409, {
            kind: 'conflict',
            reason: 'base-state-unavailable',
            recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
            conflictingFields: [],
            currentVersion: current,
            current: server.record,
          });
        }
        server.record = { ...body.envelope, version: current + 1 };
        return jsonResponse(200, server.record);
      }
      server.timeline.push({ step: 'GET' });
      return server.record
        ? jsonResponse(200, server.record)
        : jsonResponse(404, {});
    },
  ) as unknown as typeof fetch;
}

function resetWorld(): void {
  uninstallCampaignPersistenceWiring();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  _resetCampaignSyncTransportsForTest();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  clientSafeStorage.removeItem('campaign-store');
  jest.clearAllMocks();
}

describe("a co-op host's two windows take turns moving the clock", () => {
  beforeEach(resetWorld);
  afterEach(() => {
    resetWorld();
    Reflect.deleteProperty(navigator, 'locks');
  });

  /** Browser locks with this campaign's clock held by another window. */
  function lockHeldElsewhere(): { release: () => void } {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (
          _name: string,
          first: unknown,
          second?: (lock: null) => unknown,
        ) => {
          if (second) return second(null);
          await held;
          return (first as (lock: object) => unknown)({});
        },
      },
    });
    return { release: () => release() };
  }

  /** A saved host campaign, live here, and its server. */
  async function hostedCampaign() {
    const store = getCampaignStore();
    store.getState().createCampaign('Two Windows', 'mercenary', undefined, {
      coopSession: createHostCoopSession('ROOM42', MATCH_ID),
    });
    const server: IFakeServer = { record: null, timeline: [] };
    stubServer(server);
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().markDirty();
    await useCampaignPersistenceStore.getState().saveCampaign();
    const record = server.record as unknown as SerializedCampaign;
    const day = record.body.currentDate;
    const next = new Date(Date.parse(day) + DAY_MS).toISOString();
    const write = (body: Partial<SerializedCampaign['body']>): void => {
      const row = server.record as SerializedCampaign;
      server.record = {
        ...row,
        version: row.version + 1,
        body: { ...row.body, ...body },
      };
    };
    return { store, server, day, next, write };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it('waits while the other window saves its day, then advances', async () => {
    const { store, server, day, next, write } = await hostedCampaign();
    // A guest's day the host approved: its work is not saved yet.
    write({ currentDate: next, owedDayWork: [day] });
    await useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: store.getState().campaign?.id ?? '' },
    });
    const { release } = lockHeldElsewhere();
    server.timeline.length = 0;

    const advancing = store.getState().advanceDay();
    await settle();
    expect(server.timeline).toEqual([]);
    expect(store.getState().dayAdvanceInFlight).toBe(true);

    write({ owedDayWork: undefined });
    release();
    expect(await advancing).not.toBeNull();
    expect(server.timeline.filter(({ step }) => step === 'PUT')).toHaveLength(
      1,
    );
    expect(store.getState().campaign?.currentDate.toISOString()).toBe(
      new Date(Date.parse(next) + DAY_MS).toISOString(),
    );
    expect(store.getState().campaign?.owedDayWork).toBeUndefined();
    expect(useCampaignPersistenceStore.getState().saveState).not.toBe(
      'conflict',
    );
    expect(store.getState().dayAdvanceInFlight).toBe(false);
  });

  it('applies nothing when the other window advanced the same day', async () => {
    const { store, server, next, write } = await hostedCampaign();
    const { release } = lockHeldElsewhere();
    server.timeline.length = 0;
    const advancing = store.getState().advanceDay();
    write({ currentDate: next });
    release();
    expect(await advancing).toBeNull();
    expect(server.timeline).toEqual([{ step: 'GET' }]);
    expect(store.getState().campaign?.currentDate.toISOString()).toBe(next);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('already advanced in another window'),
      }),
    );
  });
});
