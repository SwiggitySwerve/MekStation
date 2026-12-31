/**
 * Real day/travel actions, post-battle processing, rollback and persist reload.
 * HTTP alone holds and rejects the co-op commit; unrelated processors are left
 * out so the assertions measure outcome preservation and exactly-once effects.
 */
import type {
  SerializedCampaign,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import {
  DayPhase,
  getDayPipeline,
  _resetDayPipeline,
} from '@/lib/campaign/dayPipeline';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { battleDelta } from '@/lib/campaign/processors/__tests__/postBattleFixtures.test-helpers';
import { makeRosterPilot } from '@/lib/campaign/processors/__tests__/rosterPilot.test-helpers';
import { createPostBattleProcessor } from '@/lib/campaign/processors/postBattleProcessor';
import { loadStarMap } from '@/lib/starmap/starMap';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { usePilotStore } from '@/stores/usePilotStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';
import { applyReviewedOutcome } from '../reviewedOutcome';
import { settleQueuedBattles } from '../settleQueuedBattles';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { emptyCombatOutcome } from './emptyCombatOutcome.test-helpers';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/processors', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/processors')>(
    '@/lib/campaign/processors',
  ),
  registerBuiltinProcessors: jest.fn(),
}));

const HOST = 'rollback-outcome-host';
const persistence = () => useCampaignPersistenceStore.getState();

const first = emptyCombatOutcome('battle-before-snapshot');
const late = emptyCombatOutcome('battle-after-snapshot');
const fought: ICombatOutcome = {
  ...late,
  unitDeltas: [battleDelta('ace-mech', GameSide.Player, 'ace')],
};

beforeAll(loadStarMap);

describe('outcomes across failed campaign commits', () => {
  let store: ReturnType<typeof useCampaignStore>;
  let remote: SerializedCampaign;
  let holdPut: boolean;
  let failPut: (error: Error) => void;
  let putStarted: Promise<void>;
  let signalPutStarted: () => void;
  let puts: Array<{ date: string; pending: string[] }>;

  function bind(): void {
    registerCampaignStoreAccessor(() => store);
    installCampaignPersistenceWiring();
  }

  function reload(): void {
    uninstallCampaignPersistenceWiring();
    const saved = localStorage.getItem('campaign-store');
    if (saved === null) throw new Error('Missing persisted copy');
    persistence().reset();
    __resetCampaignPersistenceCoordinationForTests();
    resetCampaignStore();
    localStorage.setItem('campaign-store', saved);
    store = useCampaignStore();
    bind();
  }

  async function world(
    coop: boolean,
    rosterOf?: (campaignId: string) => SerializedCampaignRosterState,
  ): Promise<void> {
    const campaign = {
      ...buildPopulatedCampaign(),
      coopSession: coop
        ? createHostCoopSession('ROOM-ROLLBACK', 'rollback-race')
        : undefined,
      pendingBattleOutcomes: [first],
      processedBattleIds: ['previously-applied'],
      recentlyAppliedOutcomes: [],
    };
    remote = {
      ...buildSerializedCampaign(
        campaign,
        'server',
        3,
        rosterOf?.(campaign.id),
      ),
      instanceId: HOST,
      authority: sourceCampaignAuthority(),
    };
    resetCampaignStore();
    store = useCampaignStore();
    store.getState().switchCampaign(campaign);
    store.getState().setCachedCampaignKey({ instanceId: HOST, revision: 3 });
    bind();
    await persistence().loadCampaign(campaign.id);
    // A co-op day knows its own save by the time it was made, so the clock
    // must not still show the time of the record above.
    jest.setSystemTime(Date.now() + 1000);
  }

  function pendingIds(): string[] {
    return store
      .getState()
      .pendingBattleOutcomes.map((battle) => battle.matchId)
      .sort();
  }

  function expectPending(battles: readonly ICombatOutcome[]): void {
    const ids = battles.map((battle) => battle.matchId).sort();
    expect(pendingIds()).toEqual(ids);
    expect(
      store
        .getState()
        .campaign?.pendingBattleOutcomes?.map((battle) => battle.matchId)
        .sort(),
    ).toEqual(ids);
    expect(store.getState().processedBattleIds).toEqual(['previously-applied']);
    const cache = JSON.parse(
      localStorage.getItem('campaign-store') ?? '{}',
    ) as {
      state?: {
        campaign?: {
          pendingBattleOutcomes?: ICombatOutcome[];
          processedBattleIds?: string[];
        };
      };
    };
    expect(
      cache.state?.campaign?.pendingBattleOutcomes
        ?.map((battle) => battle.matchId)
        .sort(),
    ).toEqual(ids);
    expect(cache.state?.campaign?.processedBattleIds).toEqual([
      'previously-applied',
    ]);
  }

  function expectAppliedOnce(battles: readonly ICombatOutcome[]): void {
    expect(pendingIds()).toEqual([]);
    const applied = store.getState().campaign?.recentlyAppliedOutcomes ?? [];
    for (const battle of battles) {
      expect(
        store
          .getState()
          .processedBattleIds.filter((id) => id === battle.matchId),
      ).toHaveLength(1);
      expect(
        applied.filter((entry) => entry.matchId === battle.matchId),
      ).toHaveLength(1);
    }
  }

  /**
   * One failed attempt and one successful retry. The battle that came during
   * the failure is still unsaved after the reload, so the host saves it once,
   * on the old date, before the retry (6.2a).
   */
  function expectOneRetry(before: string): void {
    const attempt = { date: puts[0].date, pending: [] };
    expect(attempt.date).not.toBe(before);
    expect(puts).toEqual([
      attempt,
      { date: before, pending: [first.matchId, late.matchId].sort() },
      attempt,
    ]);
  }

  function destination(): string {
    const id = [
      'tharkad',
      'luthien',
      'new-avalon',
      'sian',
      'atreus',
      'outreach',
      'galatea',
      'hesperus-ii',
    ].find(
      (systemId) =>
        store.getState().previewTravelToSystem(systemId)?.status === 'ready',
    );
    if (!id) throw new Error('No valid travel destination');
    return id;
  }

  beforeEach(() => {
    jest.useFakeTimers();
    uninstallCampaignPersistenceWiring();
    localStorage.clear();
    persistence().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignRosterStore.getState().reset();
    _resetDayPipeline();
    getDayPipeline().register(postBattleProcessor);
    holdPut = true;
    puts = [];
    failPut = () => {
      throw new Error('No PUT to fail');
    };
    signalPutStarted = () => {
      throw new Error('Missing start signal');
    };
    putStarted = new Promise<void>((resolve) => {
      signalPutStarted = resolve;
    });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.method !== 'PUT')
        return { ok: true, status: 200, json: async () => remote } as Response;
      const { body: sent } = (
        JSON.parse(String(init.body)) as { envelope: SerializedCampaign }
      ).envelope;
      puts.push({
        date: sent.currentDate,
        pending: (sent.pendingBattleOutcomes ?? [])
          .map((battle) => battle.matchId)
          .sort(),
      });
      if (holdPut)
        return new Promise<Response>((_resolve, reject) => {
          failPut = reject;
          signalPutStarted();
        });
      const body = JSON.parse(String(init.body)) as {
        envelope: SerializedCampaign;
        baseVersion: number;
      };
      expect(body.baseVersion).toBe(remote.version);
      remote = {
        ...body.envelope,
        version: remote.version + 1,
        instanceId: HOST,
        authority: sourceCampaignAuthority(),
      };
      return { ok: true, status: 200, json: async () => remote } as Response;
    });
  });

  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    persistence().reset();
    __resetCampaignPersistenceCoordinationForTests();
    _resetDayPipeline();
    jest.restoreAllMocks();
    jest.useRealTimers();
    localStorage.clear();
  });

  it.each([false, true])(
    'restores the failed day and keeps a late outcome through reload and one retry (duplicate delivery: %s)',
    async (duplicate) => {
      await world(true);
      const date = remote.body.currentDate;
      const committing = store.getState().advanceDay();
      await putStarted;
      expect(store.getState().processedBattleIds).toContain(first.matchId);
      expect(pendingIds()).toEqual([]);
      store.getState().enqueueOutcome(late);
      if (duplicate) {
        // A repeated completion is ignored while tentatively processed; rollback
        // must restore the original queued copy, not keep that tentative id.
        store.getState().enqueueOutcome(first);
      }
      failPut(new Error('Forced co-op day commit failure'));
      await expect(committing).resolves.toBeNull();
      expectPending([first, late]);
      expect(persistence().dirty).toBe(true);
      expect(store.getState().campaign?.recentlyAppliedOutcomes).toEqual([]);
      reload();
      expect(pendingIds()).toEqual([late.matchId, first.matchId].sort());
      await persistence().loadCampaign(remote.campaignId);
      expectPending([first, late]);
      holdPut = false;
      await expect(store.getState().advanceDay()).resolves.not.toBeNull();
      expectAppliedOnce([first, late]);
      expectOneRetry(date);
      reload();
      await persistence().loadCampaign(remote.campaignId);
      expectAppliedOnce([first, late]);
      store.getState().enqueueOutcome(first);
      store.getState().enqueueOutcome(late);
      expectAppliedOnce([first, late]);
    },
  );

  it('keeps a late outcome through failed co-op travel, reload and a successful travel retry', async () => {
    await world(true);
    const target = destination();
    const before = store.getState().campaign;
    const date = remote.body.currentDate;
    const committing = store.getState().travelToSystem(target);
    await putStarted;
    store.getState().enqueueOutcome(late);
    failPut(new Error('Forced co-op travel commit failure'));
    await expect(committing).resolves.toBe(false);
    expectPending([first, late]);
    expect(store.getState().campaign?.currentSystemId).toBe(
      before?.currentSystemId,
    );
    reload();
    await persistence().loadCampaign(remote.campaignId);
    expectPending([first, late]);
    holdPut = false;
    await expect(store.getState().travelToSystem(target)).resolves.toBe(true);
    // The first travel day applies the queued battles, as any day does.
    expectAppliedOnce([first, late]);
    expect(store.getState().campaign?.currentSystemId).toBe(target);
    expectOneRetry(date);
    await store.getState().advanceDay();
    expectAppliedOnce([first, late]);
  });

  // Each is what the page itself calls: the review's Apply and Retry, and the
  // settling that records a finished co-op mission.
  it.each(['Apply', 'Retry', 'co-op settling'])(
    'counts a retried day and battle once after %s during the failed save',
    async (action) => {
      await world(true, (campaignId) => ({
        campaignId,
        units: [],
        pilots: [serializeRosterEntry(makeRosterPilot('ace'))],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      }));
      usePilotStore.setState({ pilots: [], vaultLoaded: true });
      getDayPipeline().register({
        id: 'day-xp',
        phase: DayPhase.PERSONNEL,
        displayName: 'Day XP',
        process(campaign) {
          const { applyPilotPatches, pilots } =
            useCampaignRosterStore.getState();
          applyPilotPatches(new Map([['ace', { xp: pilots[0].xp + 10 }]]));
          return { campaign, events: [] };
        },
      });
      const ace = () => {
        const [{ xp, campaignXpEarned, campaignMissions }] =
          useCampaignRosterStore.getState().pilots;
        return { dayXp: xp - campaignXpEarned, campaignMissions };
      };

      const committing = store.getState().advanceDay();
      await putStarted;
      expect(ace()).toEqual({ dayXp: 10, campaignMissions: 0 });
      store.getState().enqueueOutcome(fought);
      const wait = 'Wait for the campaign clock to finish advancing.';
      if (action === 'Apply') {
        expect(await applyReviewedOutcome(store, fought)).toEqual({
          failure: wait,
        });
      } else if (action === 'Retry') {
        expect(
          await store.getState().retryOutcomeApplication(fought.matchId),
        ).toBe(false);
        expect(store.getState().outcomeApplyErrors[fought.matchId]).toBe(wait);
      } else {
        await expect(settleQueuedBattles()).rejects.toThrow(wait);
      }
      failPut(new Error('Forced co-op day commit failure'));
      await expect(committing).resolves.toBeNull();
      expect(ace()).toEqual({ dayXp: 0, campaignMissions: 0 });
      expectPending([first, fought]);

      holdPut = false;
      await expect(store.getState().advanceDay()).resolves.not.toBeNull();
      expectAppliedOnce([first, fought]);
      expect(ace()).toEqual({ dayXp: 10, campaignMissions: 1 });
      expect(remote.body.rosterProjection?.pilots).toMatchObject([
        { campaignMissions: 1, campaignXpEarned: 1, xp: 11 },
      ]);
    },
  );

  it.each(['day', 'travel'] as const)(
    'keeps ordinary synchronous single-player %s rollback and retry unchanged',
    async (operation) => {
      await world(false);
      const before = store.getState();
      const save = before.saveCampaign;
      const target = operation === 'travel' ? destination() : null;
      store.setState({
        saveCampaign: () => {
          throw new Error('Forced synchronous save-tail failure');
        },
      });
      const failed = target
        ? store.getState().travelToSystem(target)
        : store.getState().advanceDay();
      expect(failed).toBe(operation === 'day' ? null : false);
      expect(store.getState().campaign).toBe(before.campaign);
      expect(store.getState().pendingBattleOutcomes).toBe(
        before.pendingBattleOutcomes,
      );
      expect(store.getState().processedBattleIds).toBe(
        before.processedBattleIds,
      );
      expectPending([first]);
      store.setState({ saveCampaign: save });
      reload();
      await persistence().loadCampaign(remote.campaignId);
      expectPending([first]);
      if (target) {
        expect(store.getState().travelToSystem(target)).toBe(true);
        expectAppliedOnce([first]);
      }
      expect(store.getState().advanceDay()).not.toBeNull();
      expectAppliedOnce([first]);
    },
  );
});
