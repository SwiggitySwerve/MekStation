/**
 * Row 2.3.44: the "awards changed, not yet saved" mark across an in-flight
 * award save, at the pilot store's API.
 *
 * A "grant" here is what writeAwardGrants does: write the vault in memory,
 * then markUnsavedPilotAwards. A "rollback" is what restoreVault does: put
 * the vault awards back, then clearUnsavedPilotAwards.
 *
 * Pilot requests go to the real Pages Router handlers over the real
 * `PilotService` / `PilotRepository` on in-memory SQLite, each held until the
 * test serves and answers it (heldPilotRequests). No sleeps.
 */

import type { IPilotAward } from '@/types/award/AwardInterfaces';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository, resetPilotService } from '@/services/pilots';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  clearUnsavedPilotAwards,
  markUnsavedPilotAwards,
  resetPilotRequestsForTests,
} from '@/stores/usePilotStore.api';

import {
  answer,
  awardsOf,
  createVaultPilot,
  drain,
  flush,
  holdPilotRequests,
  open,
  serve,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from './heldPilotRequests.test-helpers';

function resetWorld(): void {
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

const award = (awardId: string): IPilotAward => ({
  awardId,
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-1' },
  timesEarned: 1,
});

/** writeAwardGrants: vault in memory, then the mark. */
function grant(pilotId: string, awardId: string): void {
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((p) =>
      p.id === pilotId
        ? { ...p, awards: [...(p.awards ?? []), award(awardId)] }
        : p,
    ),
  }));
  markUnsavedPilotAwards([pilotId]);
}

/** restoreVault: the attempt's awards go back, then the mark clears. */
function rollback(pilotId: string, awards: readonly IPilotAward[]): void {
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((p) =>
      p.id === pilotId ? { ...p, awards: [...awards] } : p,
    ),
  }));
  clearUnsavedPilotAwards([pilotId]);
}

const ids = (pilotId: string) => ({
  vault: Object.keys(awardsOf(vaultPilot(pilotId))).sort(),
  sqlite: Object.keys(awardsOf(serverPilot(pilotId))).sort(),
});

const putFor = (held: HeldRequest[], pilotId: string): HeldRequest => {
  const put = open(held, 'PUT').find(
    (r) => r.path === `/api/pilots/${pilotId}`,
  );
  if (!put) throw new Error('expected an open PUT');
  return put;
};

/** A load sent now and handled by the server now; answered later. */
async function loadServedNow(held: HeldRequest[]) {
  const load = usePilotStore.getState().loadPilots();
  await flush();
  const gets = open(held, 'GET');
  const get = gets[gets.length - 1];
  await serve(get);
  return { load, get };
}

describe('row 2.3.44: the unsaved-awards mark with a save in flight', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('a grant made while an earlier save is in flight survives that save settling and a load answered after it', async () => {
    const { held, pilotId } = buildWorld();
    grant(pilotId, 'day-1');
    void usePilotStore.getState().savePilotAwards(pilotId);
    await flush();
    const first = putFor(held, pilotId);

    // Day 2 grants while day 1's PUT (carrying day-1 only) is out.
    grant(pilotId, 'day-2');
    await answer(first);
    // Day 1's save settled; day 2's grant is still unsaved.
    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;
    expect(ids(pilotId).vault).toEqual(['day-1', 'day-2']);

    void usePilotStore.getState().savePilotAwards(pilotId);
    await drain(held);
    expect(ids(pilotId)).toEqual({
      vault: ['day-1', 'day-2'],
      sqlite: ['day-1', 'day-2'],
    });
  });

  it('two grants, two saves queued before either lands: the PUT that lands last carries every award', async () => {
    const { held, pilotId } = buildWorld();
    grant(pilotId, 'day-1');
    void usePilotStore.getState().savePilotAwards(pilotId);
    grant(pilotId, 'day-2');
    void usePilotStore.getState().savePilotAwards(pilotId);
    await flush();
    // A load handled before either PUT lands, answered after both.
    const { load, get } = await loadServedNow(held);
    await answer(putFor(held, pilotId));
    await answer(putFor(held, pilotId));
    await answer(get);
    await load;
    await drain(held);
    expect(ids(pilotId)).toEqual({
      vault: ['day-1', 'day-2'],
      sqlite: ['day-1', 'day-2'],
    });
  });

  it('rolling back a grant made while an earlier save is in flight keeps that save protected', async () => {
    const { held, pilotId } = buildWorld();
    grant(pilotId, 'day-1');
    void usePilotStore.getState().savePilotAwards(pilotId);
    await flush();
    const first = putFor(held, pilotId);
    const day1 = vaultPilot(pilotId)?.awards ?? [];

    grant(pilotId, 'day-2');
    rollback(pilotId, day1);
    // Sent after the rollback, handled before day 1's PUT lands.
    const { load, get } = await loadServedNow(held);
    await answer(first);
    await answer(get);
    await load;
    expect(ids(pilotId)).toEqual({ vault: ['day-1'], sqlite: ['day-1'] });
  });

  it('after a rollback with no save out, the pilot leaves the chain and a load replaces from SQLite', async () => {
    const { held, pilotId } = buildWorld();
    grant(pilotId, 'day-1');
    rollback(pilotId, []);
    usePilotStore.setState((state) => ({
      pilots: state.pilots.map((p) => ({
        ...p,
        awards: [award('vault-only')],
      })),
    }));
    const load = usePilotStore.getState().loadPilots();
    await drain(held);
    await load;
    expect(ids(pilotId)).toEqual({ vault: [], sqlite: [] });
  });
});
