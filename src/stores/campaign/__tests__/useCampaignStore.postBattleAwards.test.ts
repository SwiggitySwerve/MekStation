/**
 * Row 2.3.86 (2.3.13 PR3b): the awards an applied battle earns are granted at
 * battle end and follow the vault's existing save contract (the per-pilot
 * `awardSaves` chain and the unsaved mark, #3566/#3576).
 *
 * - Day pipeline (single player, co-op host, Advance Week): granted in memory
 *   while the day is computed, saved only once the day stands
 *   (`persistDayAwardGrants`). A day that is not saved takes the grant back,
 *   sends no PUT and clears the mark.
 * - Review page apply and the store retry: saved at once. A campaign save that
 *   then fails leaves the outcome pending; re-applying it after a reload must
 *   not earn the award twice (`timesEarned` stays 1).
 * - The 1st of the month plus a battle that day: the monthly run (phase 100)
 *   grants first, the battle (phase 350) finds the held award, so each award
 *   is granted once.
 *
 * The post-battle and auto-award processors, the stores and the day commit
 * are the real ones (campaignDayWorld, heldPilotRequests). No sleeps.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import { DayPhase, getDayPipeline } from '@/lib/campaign/dayPipeline';
import { createAutoAwardsProcessor } from '@/lib/campaign/processors/autoAwardsProcessor';
import {
  applyPostBattle,
  createPostBattleProcessor,
} from '@/lib/campaign/processors/postBattleProcessor';
import {
  answer,
  drain,
  flush,
  openPut,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';

import {
  BATTLE,
  battleOutcome,
  battleRosterEntry,
  buildBattleWorld as buildWorld,
  buildDayWorld,
  loadServedNow,
  pilotPuts,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);
const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

/** awardId -> timesEarned, one key per entry (a duplicate entry would show). */
function earned(pilot: IPilot | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of pilot?.awards ?? []) {
    out[a.awardId] = (out[a.awardId] ?? 0) + a.timesEarned;
  }
  return out;
}

const both = (pilotId: string) => ({
  vault: earned(vaultPilot(pilotId)),
  sqlite: earned(serverPilot(pilotId)),
});

/** What the battle (two kills, one mission) earns a pilot with no tallies. */
const BATTLE_GRANTS = {
  'campaign-initiate': 1,
  'first-blood': 1,
  recruit: 1,
  survivor: 1,
};

const JUNE_10 = '3025-06-10T00:00:00.000Z';

/**
 * Another client stores an award SQLite has and the vault lacks; a later load
 * replaces the vault's awards from SQLite (the pilot is no longer marked).
 */
async function expectNextLoadReplacesFromSqlite(
  held: HeldRequest[],
  pilotId: string,
): Promise<void> {
  const { getPilotRepository } = await import('@/services/pilots');
  getPilotRepository().update(pilotId, {
    awards: [
      {
        awardId: 'elsewhere',
        earnedAt: '3025-05-01T00:00:00.000Z',
        context: {},
        timesEarned: 1,
      },
    ],
  });
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
  expect(earned(vaultPilot(pilotId))).toEqual({ elsewhere: 1 });
}

describe('PR3b G1/G2: a day-pipeline grant is saved only once the day stands', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('G1 single player: First Blood at the campaign date, saved with the day, not before', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    // A load handled before the day and answered after it.
    const { load, get } = await loadServedNow(held);

    expect(store.getState().advanceDay()).not.toBeNull();
    expect(both(pilotId)).toEqual({ vault: BATTLE_GRANTS, sqlite: {} });
    expect(vaultPilot(pilotId)?.awards?.map((a) => a.earnedAt)).toEqual(
      Array(4).fill(JUNE_10),
    );
    expect(pilotPuts(held, pilotId)).toHaveLength(1);

    await answer(get);
    await load;
    await drain(held);

    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });
  });

  it('G1 single player rollback: a refused day save drops the grant, sends no PUT and clears the mark', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    store.setState({
      saveCampaign: () => ({ committed: false, reason: 'disk full' }),
    });

    expect(store.getState().advanceDay()).toBeNull();
    await flush();

    expect(both(pilotId)).toEqual({ vault: {}, sqlite: {} });
    expect(pilotPuts(held, pilotId).map((r) => r.path)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('G2 co-op: a load answered while the day save is out keeps the grant, and the save stores it', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(server.heldPuts).toHaveLength(1);
    expect(both(pilotId)).toEqual({ vault: BATTLE_GRANTS, sqlite: {} });

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;
    expect(earned(vaultPilot(pilotId))).toEqual(BATTLE_GRANTS);

    server.heldPuts[0]('ok');
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it('G2 co-op, the day save fails: the grant is dropped even after a load replaced the vault, and the mark clears', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(earned(vaultPilot(pilotId))).toEqual(BATTLE_GRANTS);
    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    server.heldPuts[0]('fail');
    expect(await pending).toBeNull();
    await drain(held);

    expect(both(pilotId)).toEqual({ vault: {}, sqlite: {} });
    expect(pilotPuts(held, pilotId).map((r) => r.path)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });
});

/**
 * A reload after the campaign save failed: the client starts again from what
 * the server holds - the campaign with the battle still pending, the roster
 * as it was, and the pilot list from SQLite.
 */
async function reloadAfterFailedCampaignSave(
  world: Awaited<ReturnType<typeof buildWorld>>,
): Promise<void> {
  const { store, held, outcome, pilotId } = world;
  const campaign = store.getState().campaign!;
  store.setState({
    campaign: {
      ...campaign,
      pendingBattleOutcomes: [outcome],
      processedBattleIds: [],
    },
    pendingBattleOutcomes: [outcome],
    processedBattleIds: [],
    reviewedBattleIds: {},
    outcomeApplyErrors: {},
  });
  useCampaignRosterStore.setState({ pilots: [battleRosterEntry(pilotId)] });
  usePilotStore.setState({ pilots: [], vaultLoaded: false });
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
}

describe('PR3b G3/G4: outside the pipeline the grant is saved at once, and a re-apply never earns it twice', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('G3 review page apply: saved at once; campaign save fails, reload, re-apply: timesEarned stays 1', async () => {
    const world = await buildWorld('single');
    const { store, held, outcome, pilotId } = world;

    // What review.tsx handleApply does.
    applyPostBattle(outcome, store.getState().campaign!, campaignDayStores);
    expect(openPut(held, pilotId)).toBeDefined();
    await drain(held);
    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });

    await reloadAfterFailedCampaignSave(world);
    expect(earned(vaultPilot(pilotId))).toEqual(BATTLE_GRANTS);

    applyPostBattle(outcome, store.getState().campaign!, campaignDayStores);
    await drain(held);

    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });
  });

  it('G4 store retry: saved at once; campaign save fails, reload, retry again: timesEarned stays 1', async () => {
    const world = await buildWorld('single');
    const { store, held, pilotId } = world;
    store.setState({
      saveCampaign: () => ({ committed: false, reason: 'disk full' }),
    });

    expect(store.getState().retryOutcomeApplication(BATTLE)).toBe(true);
    await drain(held);
    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });

    await reloadAfterFailedCampaignSave(world);
    expect(store.getState().retryOutcomeApplication(BATTLE)).toBe(true);
    await drain(held);

    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });
  });
});

const JULY_1 = new Date('3025-07-01T00:00:00Z');

/** One kill from an earlier battle, never granted: First Blood is due. */
const blooded = (pilotId: string): ICampaignRosterEntry => ({
  ...battleRosterEntry(pilotId),
  campaignKills: 1,
});

/** The monthly grants for a pilot hired 3020-01-01, on 3025-07-01. */
const SERVICE = {
  'one-year-service': 1,
  'two-year-service': 1,
  'five-year-service': 1,
};

describe('PR3b G6: the 1st of the month plus a battle that day grants each award once', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('the monthly run grants First Blood first; the battle adds Warrior and Campaign Initiate, not First Blood again; one save', async () => {
    const world = await buildDayWorld('single', {
      matchId: 'match-g6',
      date: JULY_1,
      processor: postBattleProcessor,
      rosterEntry: blooded,
    });
    getDayPipeline().register(autoAwardsProcessor);
    const { store, held, pilotId } = world;
    const outcome = battleOutcome(pilotId);
    store.setState({
      pendingBattleOutcomes: [outcome],
      campaign: {
        ...store.getState().campaign!,
        pendingBattleOutcomes: [outcome],
      },
    });

    expect(store.getState().advanceDay()).not.toBeNull();
    await drain(held);

    const expected = {
      ...SERVICE,
      'first-blood': 1,
      warrior: 1,
      'campaign-initiate': 1,
      recruit: 1,
      survivor: 1,
    };
    expect(both(pilotId)).toEqual({ vault: expected, sqlite: expected });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });
});

/** A day processor that queues `outcome` on `date`, before the battle phase. */
function queueOnDate(date: string, outcome: ICombatOutcome) {
  return {
    id: 'test-queue-battle',
    phase: DayPhase.MISSIONS - 60,
    displayName: 'Queue a battle (test)',
    process: (
      campaign: Parameters<typeof postBattleProcessor.process>[0],
      day: Date,
    ) =>
      day.toISOString() === date
        ? {
            events: [],
            campaign: {
              ...campaign,
              pendingBattleOutcomes: [outcome],
            } as typeof campaign,
          }
        : { events: [], campaign },
  };
}

describe('PR3b: Advance Week with a battle mid-week grants once and saves once', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('the battle on the 4th day grants First Blood and Campaign Initiate once; one PUT for the run', async () => {
    const world = await buildDayWorld('single', {
      matchId: 'match-week',
      date: new Date(JUNE_10),
      processor: postBattleProcessor,
      rosterEntry: battleRosterEntry,
    });
    const { store, held, pilotId } = world;
    const pipeline = getDayPipeline();
    pipeline.register(autoAwardsProcessor);
    pipeline.register(
      queueOnDate('3025-06-13T00:00:00.000Z', battleOutcome(pilotId)),
    );

    const reports = await store.getState().advanceDays(7);
    expect(reports).toHaveLength(7);
    expect(store.getState().processedBattleIds).toContain(BATTLE);
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
    await drain(held);

    expect(both(pilotId)).toEqual({
      vault: BATTLE_GRANTS,
      sqlite: BATTLE_GRANTS,
    });
    expect(vaultPilot(pilotId)?.awards?.map((a) => a.earnedAt)).toEqual(
      Array(4).fill('3025-06-13T00:00:00.000Z'),
    );
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });
});
