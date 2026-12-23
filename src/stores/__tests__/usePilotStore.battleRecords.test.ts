/**
 * Battle records ride the pilot award save chain (row 2.3.13 PR3a, ruling P5):
 * the same per-pilot queue, the same unsaved mark and the same list-load
 * merge as the vault's awards. No second writer and no second chain.
 *
 * Pilot requests go to the real Pages Router handlers over the real
 * `PilotService` / `PilotRepository` on in-memory SQLite, each held until the
 * test serves and answers it (heldPilotRequests). No sleeps.
 */

import type { IPilotBattleRecord } from '@/types/pilot';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  markUnsavedPilotAwards,
  resetPilotRequestsForTests,
} from '@/stores/usePilotStore.api';

import {
  answer,
  createVaultPilot,
  drain,
  flush,
  holdPilotRequests,
  openPut,
  serverPilot,
  vaultPilot,
} from './heldPilotRequests.test-helpers';

function resetWorld(): void {
  localStorage.clear();
  jest.restoreAllMocks();
  usePilotStore.setState({ pilots: [], error: null, isLoading: false });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  resetPilotRequestsForTests();
}

function buildWorld() {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotId = createVaultPilot('Alpha');
  const held = holdPilotRequests();
  const pilot = serverPilot(pilotId);
  if (!pilot) throw new Error('expected pilot in SQLite');
  usePilotStore.setState({ pilots: [pilot] });
  return { held, pilotId };
}

const battle = (matchId: string): IPilotBattleRecord => ({
  matchId,
  campaignId: 'campaign-1',
  contractId: 'contract-1',
  scenarioId: null,
  appliedOn: '3025-06-01T00:00:00.000Z',
  kills: 1,
  damageDealt: 10,
  damageReceived: 2,
  survived: true,
  result: 'victory',
});

/** What applyOutcome does: write the vault in memory, then the mark. */
function record(pilotId: string, matchId: string): void {
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((p) =>
      p.id === pilotId
        ? { ...p, battleRecords: [...(p.battleRecords ?? []), battle(matchId)] }
        : p,
    ),
  }));
  markUnsavedPilotAwards([pilotId]);
}

const matchIds = (records: readonly IPilotBattleRecord[] | undefined) =>
  (records ?? []).map((r) => r.matchId);

const ids = (pilotId: string) => ({
  vault: matchIds(vaultPilot(pilotId)?.battleRecords),
  sqlite: matchIds(serverPilot(pilotId)?.battleRecords),
});

describe('battle records on the pilot award save chain', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('a marked record survives a list load answered before its save, and the save stores it', async () => {
    const { held, pilotId } = buildWorld();
    record(pilotId, 'match-1');

    const load = usePilotStore.getState().loadPilots();
    await drain(held);
    await load;
    expect(ids(pilotId)).toEqual({ vault: ['match-1'], sqlite: [] });

    void usePilotStore.getState().savePilotAwards(pilotId);
    await drain(held);
    expect(ids(pilotId)).toEqual({ vault: ['match-1'], sqlite: ['match-1'] });
  });

  it('T6: a load with no mark replaces the records from the server', async () => {
    const { held, pilotId } = buildWorld();
    getPilotRepository().update(pilotId, {
      battleRecords: [battle('server-only')],
    });
    usePilotStore.setState((state) => ({
      pilots: state.pilots.map((p) => ({
        ...p,
        battleRecords: [battle('vault-only')],
      })),
    }));

    const load = usePilotStore.getState().loadPilots();
    await drain(held);
    await load;

    expect(ids(pilotId)).toEqual({
      vault: ['server-only'],
      sqlite: ['server-only'],
    });
  });

  it('a save the page cut off is put back and sent again by the next page', async () => {
    const { held, pilotId } = buildWorld();
    record(pilotId, 'match-1');
    void usePilotStore.getState().savePilotAwards(pilotId);
    await flush();
    openPut(held, pilotId).done = true; // The page is gone: never answered.
    usePilotStore.setState({ pilots: [] });
    resetPilotRequestsForTests();
    // The server got another record meanwhile, from another device.
    getPilotRepository().update(pilotId, { battleRecords: [battle('other')] });

    void usePilotStore.getState().loadPilots();
    await drain(held);

    expect(ids(pilotId)).toEqual({
      vault: ['other', 'match-1'],
      sqlite: ['other', 'match-1'],
    });
    expect(localStorage).toHaveLength(0);
  });

  it('T7: a queued save carries the records the vault held when it was asked for', async () => {
    const { held, pilotId } = buildWorld();
    record(pilotId, 'day-1');
    void usePilotStore.getState().savePilotAwards(pilotId);
    await flush();
    const first = openPut(held, pilotId);
    expect(matchIds(JSON.parse(first.body!).battleRecords)).toEqual(['day-1']);

    // Day 2 stands and asks for its save while day 1's PUT is out.
    record(pilotId, 'day-2');
    void usePilotStore.getState().savePilotAwards(pilotId);
    // Day 3 is computed, not yet standing (it may still be rolled back).
    record(pilotId, 'day-3-uncommitted');

    await answer(first);
    const second = openPut(held, pilotId);
    expect(matchIds(JSON.parse(second.body!).battleRecords)).toEqual([
      'day-1',
      'day-2',
    ]);
    await answer(second);
    expect(ids(pilotId).sqlite).toEqual(['day-1', 'day-2']);
  });
});
