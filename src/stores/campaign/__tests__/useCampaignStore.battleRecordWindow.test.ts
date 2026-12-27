/**
 * Row 2.3.13 PR3a: a battle record an applied outcome writes to the vault
 * (`IPilot.battleRecords`) follows the award grants' save contract.
 *
 * - Day pipeline (single player, co-op host): the record is written in
 *   memory and marked unsaved while the day is computed, and saved only once
 *   the day stands. A day that is not saved takes it back and clears the mark.
 * - Review page apply and the store retry (outside the pipeline): the record
 *   is saved at once. A campaign save that then fails leaves the outcome
 *   pending; re-applying it after a reload must not count the battle twice
 *   (records are keyed by matchId).
 *
 * The post-battle processor, the stores and the day commit are the real ones
 * (campaignDayWorld, heldPilotRequests). No sleeps.
 */

import type { IPilotBattleRecord } from '@/types/pilot';

import { applyPostBattle } from '@/lib/campaign/processors/postBattleProcessor';
import { getPilotRepository } from '@/services/pilots';
import {
  answer,
  drain,
  flush,
  open,
  openPut,
  serverPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { usePilotStore } from '@/stores/usePilotStore';

import {
  BATTLE,
  buildBattleWorld as buildWorld,
  loadServedNow,
  pilotPuts,
  recordIds,
  reloadAfterFailedCampaignSave,
  resetDayWorld,
  nextLoadReplacesFromSqlite,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const ELSEWHERE: IPilotBattleRecord = {
  matchId: 'battle-elsewhere',
  campaignId: 'another-campaign',
  contractId: null,
  scenarioId: 'scenario-x',
  appliedOn: '3025-05-01T00:00:00.000Z',
  kills: 1,
  damageDealt: 5,
  damageReceived: 5,
  survived: true,
  result: 'victory',
};

const expectNextLoadReplacesFromSqlite = nextLoadReplacesFromSqlite(
  'battleRecords',
  ELSEWHERE,
);

describe('PR3a: a day-pipeline battle record is saved only once the day stands', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('T4 single player: the record reaches SQLite with the day save, not before', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    // A load handled before the day and answered after it.
    const { load, get } = await loadServedNow(held);

    expect(store.getState().advanceDay()).not.toBeNull();
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [] });
    expect(open(held, 'PUT').map((r) => r.path)).toEqual([
      `/api/pilots/${pilotId}`,
    ]);

    await answer(get);
    await load;
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
  });

  it('T4 single player rollback: a refused day save drops the record, sends no PUT and clears the mark', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    store.setState({
      saveCampaign: () => ({ committed: false, reason: 'disk full' }),
    });

    expect(store.getState().advanceDay()).toBeNull();
    await flush();

    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('T5 co-op: a load answered while the day save is out keeps the record, and the save stores it', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(server.heldPuts).toHaveLength(1);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [] });

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);

    server.heldPuts[0]('ok');
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it('T5 co-op, the day save fails: the record is dropped even after a load replaced the vault, and the mark clears', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);
    // A load answered inside the window replaces the vault list, so the
    // rollback takes only this attempt's writes back, pilot by pilot.
    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    server.heldPuts[0]('fail');
    expect(await pending).toBeNull();
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });
});

describe('PR3a: outside the pipeline the record is saved at once, and a re-apply never doubles it (T8)', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('review page apply: saved at once; campaign save fails, reload, re-apply: still one record', async () => {
    const world = await buildWorld('single');
    const { store, held, outcome, pilotId } = world;

    // What review.tsx handleApply does.
    applyPostBattle(outcome, store.getState().campaign!, campaignDayStores);
    expect(openPut(held, pilotId)).toBeDefined();
    await drain(held);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });

    await reloadAfterFailedCampaignSave(world);
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);

    applyPostBattle(outcome, store.getState().campaign!, campaignDayStores);
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
  });

  it('store retry: saved at once; campaign save fails, reload, retry again: still one record', async () => {
    const world = await buildWorld('single');
    const { store, held, pilotId } = world;
    store.setState({
      saveCampaign: () => ({ committed: false, reason: 'disk full' }),
    });

    expect(store.getState().retryOutcomeApplication(BATTLE)).toBe(true);
    await drain(held);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });

    await reloadAfterFailedCampaignSave(world);
    expect(store.getState().retryOutcomeApplication(BATTLE)).toBe(true);
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
  });
});
