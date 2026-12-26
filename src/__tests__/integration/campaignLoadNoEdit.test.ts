/**
 * Pins PR #3371: a server load with no edit never marks dirty, arms the
 * debounce or writes. The route loader, stores and dirty bridge are real;
 * only the server fetch boundary is mocked.
 *
 * Evidence: contract-lifecycle/S1B-EDIT-PATH-TIMING.md, "Follow-up Task 1"
 * and "Task 1b": eight replacement cases red on 995a870a3, all twelve
 * legacy cases green on 1b13a167c. Matching caches remain controls.
 *
 * S1b adds the newer-slot cases: a campaign whose contract needs newer rules
 * rehydrates from its local lifecycle slot, and the server refuses the load
 * (426). The refusal is shown once; it is not retried, edited or written.
 */
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  LIFECYCLE_UNSUPPORTED_CODE,
  lifecycleRefusalBody,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { useCampaignRouteLoader } from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';

type Shape = 'sweep' | 'populated';
type Version = 'unversioned' | 'v1' | 'newer-slot';
type CacheKey = 'matching' | 'unkeyed' | 'stale';

const cases: Array<{ shape: Shape; version: Version; cache: CacheKey }> = [
  ...(['sweep', 'populated'] as const).flatMap((shape) =>
    (['unversioned', 'v1'] as const).flatMap((version) =>
      (['matching', 'unkeyed', 'stale'] as const).map((cache) => ({
        shape,
        version,
        cache,
      })),
    ),
  ),
  // S1b: the browser holds the newer-rules campaign in its lifecycle slot.
  ...(['sweep', 'populated'] as const).map((shape) => ({
    shape,
    version: 'newer-slot' as const,
    cache: 'matching' as const,
  })),
];

function campaignFixture(shape: Shape, version: Version) {
  const pack = JSON.parse(
    readFileSync(
      resolve(
        'e2e/scenario-packs/campaign/maintenance-repairbay.campaign.json',
      ),
      'utf8',
    ),
  ) as SerializedCampaign;
  const prototype = Object.values(pack.body.unitMaxStates ?? {})[0];
  if (!prototype) throw new Error('Missing fixture construction maxima');

  // Pin existing maxima for each roster ID: catalog migration is a separate
  // concern and must not require another network boundary in this load test.
  const unitMaxStates = {
    ...pack.body.unitMaxStates,
    ...Object.fromEntries(
      (pack.body.rosterProjection?.units ?? []).map((unit) => [
        unit.unitId,
        { ...prototype, unitId: unit.unitId },
      ]),
    ),
  };
  let campaign: ICampaign =
    shape === 'sweep'
      ? createCampaign('No-edit reload', 'mercenary', {
          startingFunds: 3_000_000,
        })
      : deserializeCampaignBody({ ...pack.body, unitMaxStates });

  if (version === 'v1') {
    const contract = [
      ...deserializeCampaignBody(pack.body).missions.values(),
    ][0];
    if (!contract || contract.type !== 'contract') {
      throw new Error('Missing fixture contract');
    }
    campaign = {
      ...campaign,
      missions: new Map([
        [contract.id, { ...contract, lifecycleRulesVersion: 1 }],
      ]),
    };
  }
  if (version === 'newer-slot') {
    const contract = {
      ...stagedContract(),
      lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1,
    };
    campaign = { ...campaign, missions: new Map([[contract.id, contract]]) };
  }

  return {
    campaign,
    roster: shape === 'populated' ? pack.body.rosterProjection : undefined,
  };
}

function savedResponse(record: SerializedCampaign): Response {
  return { ok: true, status: 200, json: async () => record } as Response;
}

/** The server's reader gate: the record needs rules this build cannot read. */
function refusedResponse(): Response {
  return {
    ok: false,
    status: 426,
    json: async () =>
      lifecycleRefusalBody({
        kind: 'refuse',
        status: 426,
        code: LIFECYCLE_UNSUPPORTED_CODE,
        reason: 'lifecycle-rules-unsupported',
        requiredLifecycleRules: LIFECYCLE_RULES_READER_MAX + 1,
        readerLifecycleRules: LIFECYCLE_RULES_READER_MAX,
        source: 'stored',
      }),
  } as Response;
}

function setCacheKey(
  store: ReturnType<typeof useCampaignStore>,
  cache: CacheKey,
  record: SerializedCampaign,
): void {
  const state = store.getState();
  if (cache === 'unkeyed') state.setCachedCampaignKey(null);
  if (cache === 'stale') {
    state.setCachedCampaignKey({
      instanceId: record.instanceId,
      revision: record.version - 1,
    });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  localStorage.clear();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test.each(cases)(
  '$shape / $version / $cache: loading without an edit never dirties, arms or writes',
  async ({ shape, version, cache }) => {
    const { campaign, roster } = campaignFixture(shape, version);
    const record = buildSerializedCampaign(campaign, 'device', 1, roster, {
      instanceId: 'server',
    });
    const endpoint = `/api/campaigns/${encodeURIComponent(campaign.id)}`;
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        if (String(input).startsWith(`${endpoint}/assigned-design`)) {
          // Even a failed verification that withholds cached repair limits
          // must never be treated as a player edit.
          return {
            status: 503,
            json: async () => ({ kind: 'refused', message: 'offline' }),
          } as Response;
        }
        if (String(input) !== endpoint) {
          throw new Error(`Unexpected network request: ${String(input)}`);
        }
        if (version === 'newer-slot') return refusedResponse();
        return savedResponse(record);
      });

    const initial = useCampaignStore();
    initial.setState({ campaign });
    if (version === 'newer-slot') {
      // Written by a newer build: the persist storage keeps it in the slot,
      // and the cache key names the row that build saved. This build never
      // fabricates a successful save.
      expect(localStorage.getItem('campaign-store.lifecycle')).toContain(
        'lifecycleRulesVersion',
      );
      initial.getState().setCachedCampaignKey({
        instanceId: record.instanceId,
        revision: record.version,
      });
    } else {
      // Save through production code before simulating a document reload.
      const saved = await useCampaignPersistenceStore.getState().saveCampaign();
      expect(saved.status).toBe('saved');
      expect(fetchSpy.mock.calls.map(([, init]) => init?.method)).toEqual([
        'PUT',
      ]);
    }
    setCacheKey(initial, cache, record);

    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    fetchSpy.mockClear();
    const store = useCampaignStore();
    expect(store.getState().rehydratedCampaignId).toBe(campaign.id);
    const rehydrated = store.getState().campaign;
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);

    const timerSpy = jest.spyOn(globalThis, 'setTimeout');
    const transitions: Array<{ dirty: boolean; editSeq: number }> = [];
    const unsubscribe = useCampaignPersistenceStore.subscribe((state) => {
      transitions.push({ dirty: state.dirty, editSeq: state.editSeq });
    });
    let unmount: (() => void) | undefined;

    try {
      const hook = renderHook(() =>
        useCampaignRouteLoader({
          campaign: useStore(store, (state) => state.campaign),
          rehydratedCampaignId: useStore(
            store,
            (state) => state.rehydratedCampaignId,
          ),
          isClient: true,
          router: {
            query: { id: campaign.id },
            asPath: `/gameplay/campaigns/${encodeURIComponent(campaign.id)}`,
          },
        }),
      );
      unmount = hook.unmount;
      await act(async () => {
        // Flush the resolved fetch and production load without advancing the
        // debounce clock. A failed load is asserted below, not retried here.
        for (let index = 0; index < 30; index++) await Promise.resolve();
      });

      const afterLoad = useCampaignPersistenceStore.getState();

      // Observe the full window even if load completion concealed a dirty
      // transition: an earlier timer could still send an unnecessary PUT.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3000);
      });

      if (version === 'newer-slot') {
        expect(afterLoad.saveState).toBe('error');
        expect(afterLoad.saveRefusal?.code).toBe(LIFECYCLE_UNSUPPORTED_CODE);
        expect(store.getState().campaign).toBe(rehydrated);
      } else {
        expect(afterLoad.saveState).toBe('saved');
      }
      expect(afterLoad.dirty).toBe(false);
      expect(afterLoad.editSeq).toBe(0);
      expect(transitions.length).toBeGreaterThan(0);
      expect(transitions).not.toContainEqual(
        expect.objectContaining({ dirty: true }),
      );
      expect(transitions.every((state) => state.editSeq === 0)).toBe(true);
      expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
      expect(useCampaignPersistenceStore.getState().editSeq).toBe(0);
      expect(
        timerSpy.mock.calls.filter(
          ([, delay]) => delay === AUTO_SAVE_DEBOUNCE_MS,
        ),
      ).toHaveLength(0);
      const requests = fetchSpy.mock.calls;
      expect(requests.filter(([url]) => String(url) === endpoint)).toHaveLength(
        1,
      );
      // The roster's designs are asked for together. This server fails that,
      // so each unit is then asked for alone, once.
      const together: unknown[] = [];
      const alone: unknown[] = [];
      for (const [url, init] of requests) {
        const { pathname, searchParams } = new URL(String(url), 'http://local');
        if (init?.method === 'POST') {
          expect(pathname).toBe(`${endpoint}/assigned-design`);
          const { units } = JSON.parse(String(init.body)) as {
            units: { unitId: string }[];
          };
          together.push(units.map(({ unitId }) => unitId));
          continue;
        }
        expect(init?.method ?? 'GET').toBe('GET');
        if (String(url) === endpoint) continue;
        expect(pathname).toBe(`${endpoint}/assigned-design`);
        alone.push(searchParams.get('unitId'));
      }
      const unitIds = roster?.units.map(({ unitId }) => unitId) ?? [];
      const read = version === 'newer-slot' ? [] : unitIds;
      expect(alone).toEqual(read);
      expect(together).toEqual(read.length > 1 ? [read] : []);
    } finally {
      unmount?.();
      unsubscribe();
    }
  },
);
