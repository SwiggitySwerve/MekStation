/**
 * The pilot store is not persisted, so a campaign page opened after a reload
 * has an empty vault that no load has filled. An outcome applied then must load
 * the vault first or apply nothing, or the roster moves while the career record
 * is lost for good. The player can choose to go on without the records; the
 * outcome then stays queued. A co-op guest loads nothing and writes nothing.
 *
 * The stores, the day commit, the post-battle processor and the pilot
 * handlers are the real ones (campaignDayWorld, heldPilotRequests). No sleeps.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  awardKillXP,
  awardScenarioXP,
} from '@/lib/campaign/progression/xpAwards';
import {
  drain,
  flush,
  jsonResponse,
  open,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import { applyReviewedOutcome } from '@/stores/campaign/reviewedOutcome';
import { settleQueuedBattles } from '@/stores/campaign/settleQueuedBattles';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import {
  BATTLE,
  battleRosterEntry,
  buildUnloadedWorld,
  pilotPuts,
  recordIds,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const roster = (pilotId: string): ICampaignRosterEntry =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)!;

/** The pilot list GET the client sent fails: the API is down. */
async function failListLoad(held: HeldRequest[]): Promise<void> {
  await flush();
  const gets = open(held, 'GET');
  expect(gets).toHaveLength(1);
  gets[0].done = true;
  gets[0].settle(jsonResponse(500, { error: 'pilot API down' }));
  await flush();
}

function expectQueuedAndUntouched(
  store: Awaited<ReturnType<typeof buildUnloadedWorld>>['store'],
  pilotId: string,
  held: HeldRequest[],
): void {
  const state = store.getState();
  expect(state.pendingBattleOutcomes.map((o) => o.matchId)).toEqual([BATTLE]);
  expect(state.processedBattleIds).not.toContain(BATTLE);
  expect(state.outcomeApplyErrors[BATTLE]).toMatch(/pilot vault/i);
  expect(roster(pilotId).campaignMissions).toBe(0);
  expect(roster(pilotId).campaignKills).toBe(0);
  expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
  expect(pilotPuts(held, pilotId)).toEqual([]);
}

describe('an outcome applied before the vault loaded loads it first', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('Advance Day: the roster and the record each move by one, and the record is saved with the day', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();

    const pending = store.getState().advanceDay();
    await drain(held);
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(open(held, 'GET')).toEqual([]);
    expect(held.filter((r) => r.method === 'GET')).toHaveLength(1);
    expect(roster(pilotId).campaignMissions).toBe(1);
    expect(roster(pilotId).campaignKills).toBe(2);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it('the store retry (applyPostBattle): the roster and the record each move by one, and the record is saved at once', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();

    const pending = store.getState().retryOutcomeApplication(BATTLE);
    await drain(held);
    expect(await pending).toBe(true);
    await drain(held);

    expect(roster(pilotId).campaignMissions).toBe(1);
    expect(roster(pilotId).campaignKills).toBe(2);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it.each(['retry', 'review', 'settle'])(
    '%s leaves the result queued when the campaign reopens while pilots load',
    async (action) => {
      const { store, held, outcome, pilotId } = await buildUnloadedWorld();
      const before = store.getState().campaign!;
      const pending =
        action === 'retry'
          ? store.getState().retryOutcomeApplication(BATTLE)
          : action === 'review'
            ? applyReviewedOutcome(store, outcome)
            : settleQueuedBattles().then(
                () => 'settled',
                (error: Error) => error.message,
              );

      await flush();
      expect(open(held, 'GET')).toHaveLength(1);
      store.setState({ campaign: { ...before, id: 'elsewhere' } });
      const reopened = { ...before };
      store.setState({ campaign: reopened });
      await drain(held);

      expect(await pending).toEqual(
        action === 'retry'
          ? false
          : action === 'review'
            ? { failure: CAMPAIGN_LEFT }
            : CAMPAIGN_LEFT,
      );
      const state = store.getState();
      expect(state.campaign).toBe(reopened);
      expect(state.pendingBattleOutcomes).toEqual([outcome]);
      expect(state.processedBattleIds).not.toContain(BATTLE);
      expect(state.reviewedBattleIds[BATTLE]).toBeUndefined();
      expect(state.outcomeApplyErrors[BATTLE]).toBeUndefined();
      expect(roster(pilotId).campaignMissions).toBe(0);
      expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
      expect(pilotPuts(held, pilotId)).toEqual([]);

      expect(await state.retryOutcomeApplication(BATTLE)).toBe(true);
      await drain(held);
      expect(roster(pilotId).campaignMissions).toBe(1);
      expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
      expect(pilotPuts(held, pilotId)).toHaveLength(1);
    },
  );

  it.each(['retry', 'review'])(
    '%s does not start a pilot read after leaving during the server read',
    async (action) => {
      const { store, held, outcome, pilotId } = await buildUnloadedWorld();
      const before = store.getState().campaign!;
      store.setState({ rehydratedCampaignId: before.id });
      const read = Promise.withResolvers<boolean>();
      const load = jest
        .spyOn(useCampaignPersistenceStore.getState(), 'loadCampaign')
        .mockReturnValueOnce(read.promise);
      const pending =
        action === 'retry'
          ? store.getState().retryOutcomeApplication(BATTLE)
          : applyReviewedOutcome(store, outcome);
      expect(load).toHaveBeenCalledWith(before.id);
      store.setState({ campaign: { ...before, id: 'elsewhere' } });
      const reopened = { ...before };
      store.setState({ campaign: reopened });
      read.resolve(true);
      await drain(held);

      expect(held.filter((request) => request.method === 'GET')).toHaveLength(
        0,
      );
      expect(await pending).toEqual(
        action === 'retry' ? false : { failure: CAMPAIGN_LEFT },
      );
      expect(store.getState().campaign).toBe(reopened);
      expect(store.getState().pendingBattleOutcomes).toEqual([outcome]);
      expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
      expect(roster(pilotId).campaignMissions).toBe(0);
    },
  );

  it('the roster XP is the scenario and kill XP either way; the vault holds no XP to lose', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();
    const options = store.getState().campaign!.options;
    const entry = battleRosterEntry(pilotId);
    // Neither award takes the vault pilot (xpAwards.ts), so the XP is the same
    // whether or not it was loaded.
    const xp =
      awardScenarioXP(entry, options).amount +
      awardKillXP(entry, 2, options)!.amount;
    expect(awardKillXP(entry, 2, options)!.amount).toBeGreaterThan(0);

    const pending = store.getState().advanceDay();
    await drain(held);
    await pending;

    expect(roster(pilotId).xp).toBe(xp);
    expect(roster(pilotId).campaignXpEarned).toBe(xp);
  });
});

describe('a vault load that fails applies nothing and keeps the outcome queued', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('Advance Day: no day passes and nothing moves', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();
    const before = store.getState().campaign;

    const pending = store.getState().advanceDay();
    await failListLoad(held);
    expect(await pending).toBeNull();
    await drain(held);

    expect(store.getState().campaign).toBe(before);
    expect(store.getState().dayAdvanceInFlight).toBe(false);
    expect(store.getState().pendingBattleOutcomes).toHaveLength(1);
    expect(store.getState().outcomeApplyErrors).toEqual({});
    expect(roster(pilotId).campaignMissions).toBe(0);
  });

  it('Advance Day without the pilot records, as the player chose: the day stands, the battle stays queued with its error', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();

    expect(await store.getState().advanceDay(true)).not.toBeNull();
    await drain(held);

    expect(held.filter((r) => r.method === 'GET')).toEqual([]);
    expectQueuedAndUntouched(store, pilotId, held);
  });

  it('the store retry: refused with the error, nothing moves', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();

    const pending = store.getState().retryOutcomeApplication(BATTLE);
    await failListLoad(held);
    expect(await pending).toBe(false);
    await drain(held);

    expectQueuedAndUntouched(store, pilotId, held);
  });

  it('kept queued after a failed load, it applies exactly once when the vault loads; a further retry adds nothing', async () => {
    const { store, held, pilotId } = await buildUnloadedWorld();
    const failed = store.getState().advanceDay();
    await failListLoad(held);
    expect(await failed).toBeNull();
    await drain(held);

    const next = store.getState().advanceDay();
    await drain(held);
    expect(await next).not.toBeNull();
    await drain(held);

    expect(roster(pilotId).campaignMissions).toBe(1);
    expect(roster(pilotId).campaignKills).toBe(2);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(store.getState().processedBattleIds).toContain(BATTLE);
    expect(store.getState().outcomeApplyErrors[BATTLE]).toBeUndefined();

    expect(await store.getState().retryOutcomeApplication(BATTLE)).toBe(false);
    await drain(held);
    expect(roster(pilotId).campaignMissions).toBe(1);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });
});

describe('on a co-op guest: no vault load, no vault write', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  async function buildUnloadedGuest() {
    const world = await buildUnloadedWorld();
    const campaign = world.store.getState().campaign!;
    world.store.setState({
      campaign: {
        ...campaign,
        coopSession: createGuestCoopSession('host-match', 'ROOM-G'),
      },
    });
    return world;
  }

  it('Advance Day on a guest applies nothing, loads nothing and writes nothing', async () => {
    const { store, held, pilotId } = await buildUnloadedGuest();

    expect(await store.getState().advanceDay()).toBeNull();
    await drain(held);

    expect(held.filter((r) => r.method === 'GET')).toEqual([]);
    expect(
      store.getState().pendingBattleOutcomes.map((o) => o.matchId),
    ).toEqual([BATTLE]);
    expect(roster(pilotId).campaignMissions).toBe(0);
    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
  });

  it('the store retry on a guest loads nothing and writes or saves no record', async () => {
    const { store, held, pilotId } = await buildUnloadedGuest();

    await store.getState().retryOutcomeApplication(BATTLE);
    await drain(held);

    expect(held.filter((r) => r.method === 'GET')).toEqual([]);
    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
  });
});
