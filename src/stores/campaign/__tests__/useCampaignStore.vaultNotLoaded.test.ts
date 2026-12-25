/**
 * Row 2.3.13 PR3a round 2 (review F1): the pilot store is not persisted, so a
 * campaign page opened after a reload has an empty vault that no load has
 * filled. An outcome applied then must load the vault first, or the roster
 * moves while the career record is lost for good (invariant 1).
 *
 * - Advance Day and the store retry load the vault, then apply: the roster
 *   and the record each move by one, and the record is saved.
 * - A load that fails applies nothing: no day passes, the outcome stays queued,
 *   and neither the roster nor the vault moves. Once the vault loads, the
 *   outcome applies exactly once. The player can choose to go on without the
 *   records; the outcome then stays queued with its error.
 * - A co-op guest loads nothing and writes nothing (2.3.68 W2.3).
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
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import {
  BATTLE,
  battleRosterEntry,
  buildBattleWorld,
  pilotPuts,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const roster = (pilotId: string): ICampaignRosterEntry =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)!;

const recordIds = (pilotId: string) => ({
  vault: (vaultPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
  sqlite: (serverPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
});

/** The battle queued for the vault pilot, on a page where the vault never loaded. */
async function buildUnloadedWorld() {
  const world = await buildBattleWorld('single');
  usePilotStore.setState({ pilots: [], vaultLoaded: false });
  return world;
}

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

describe('F1: an outcome applied before the vault loaded loads it first', () => {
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

  it('2.3.79: the roster XP is the scenario and kill XP either way; the vault holds no XP to lose', async () => {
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

describe('F1: a vault load that fails applies nothing and keeps the outcome queued', () => {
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

describe('F1 on a co-op guest: no vault load, no vault write (2.3.68 W2.3)', () => {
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
