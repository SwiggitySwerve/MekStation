/**
 * Row 2.3.32: a full pilot list load must not leave the vault on an older
 * list, or drop an award whose save is still landing.
 *
 * Every pilot mutation except award saves reloads the whole list, and pages
 * call `loadPilots()` on mount. On main each load replaced the vault with
 * whatever it got back, in the order the responses arrived:
 * - an older reload answered last left the vault on the older list, and
 *   `applyWound` (which counts from the vault) then wrote a wrong `wounds`;
 * - a load the server handled before an award PUT landed replaced the vault
 *   (the authoritative `IPilot.awards`, row 2.3.20) with a list lacking it.
 *
 * Pilot requests go to the real Pages Router handlers over the real
 * `PilotService` / `PilotRepository` on an in-memory SQLite database, each
 * held until the test serves and answers it. No sleeps.
 */

import type { IPilotAward } from '@/types/award/AwardInterfaces';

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
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';

import {
  answer,
  awardsOf,
  controlAbortTimeouts,
  createVaultPilot,
  drain,
  flush,
  holdPilotRequests,
  jsonResponse,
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

/** Vault pilots loaded from SQLite, with every pilot request held. */
function buildWorld(names: readonly string[]) {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotIds = names.map(createVaultPilot);
  const held = holdPilotRequests();
  usePilotStore.setState({
    pilots: pilotIds.map((id) => {
      const pilot = serverPilot(id);
      if (!pilot) throw new Error(`expected pilot ${id} in SQLite`);
      return pilot;
    }),
  });
  return { held, pilotIds };
}

const award = (awardId: string): IPilotAward => ({
  awardId,
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-1' },
  timesEarned: 1,
});

/** What `awardsOf` reports for a pilot holding only `award('award-june')`. */
const GRANTED = {
  'award-june': { earnedAt: '3025-06-01T00:00:00.000Z', count: 1 },
};

/** Grant an award in the vault and start its save, as a day advance does. */
function grantAward(pilotId: string, awardId: string): Promise<boolean> {
  usePilotStore.setState((state) => ({
    pilots: state.pilots.map((p) =>
      p.id === pilotId
        ? { ...p, awards: [...(p.awards ?? []), award(awardId)] }
        : p,
    ),
  }));
  return usePilotStore.getState().savePilotAwards(pilotId);
}

/** The open PUT for the pilot whose body sets `field`. */
function openPutOf(
  held: HeldRequest[],
  pilotId: string,
  field: 'awards' | 'wounds',
): HeldRequest {
  const put = open(held, 'PUT').find(
    (r) =>
      r.path === `/api/pilots/${pilotId}` &&
      field in (JSON.parse(r.body ?? '{}') as object),
  );
  if (!put) throw new Error(`expected an open ${field} PUT for ${pilotId}`);
  return put;
}

/** The only list load still waiting for its response. */
function openLoad(held: HeldRequest[], except?: HeldRequest): HeldRequest {
  const loads = open(held, 'GET').filter(
    (r) => r.path === '/api/pilots' && r !== except,
  );
  if (loads.length !== 1) {
    throw new Error(`expected one open list load, found ${loads.length}`);
  }
  return loads[0];
}

/** The response reaches the client as a server error. */
async function answerWith500(request: HeldRequest): Promise<void> {
  request.done = true;
  request.settle(jsonResponse(500, {}));
  await flush();
}

/** Whether a promise has settled, read without awaiting it. */
function track(promise: Promise<unknown>): { settled: boolean } {
  const state = { settled: false };
  const settle = (): void => {
    state.settled = true;
  };
  void promise.then(settle, settle);
  return state;
}

describe('row 2.3.32: pilot list loads under out-of-order responses', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(a) an older wound reload answered last does not roll the vault back, so the next wound counts right', async () => {
    const { held, pilotIds } = buildWorld(['Alpha']);
    const [id] = pilotIds;
    const store = usePilotStore.getState();

    // Wound 1 lands; the server answers its reload (1 wound), but the
    // response is slow to arrive.
    const wound1 = store.applyWound(id);
    await flush();
    await answer(openPutOf(held, id, 'wounds'));
    const staleReload = openLoad(held);
    await serve(staleReload);

    // A page-mount load brings the vault to 1 wound; wound 2 lands and its
    // reload brings the vault to 2.
    const pageLoad = store.loadPilots();
    await flush();
    await answer(openLoad(held, staleReload));
    const wound2 = store.applyWound(id);
    await flush();
    await answer(openPutOf(held, id, 'wounds'));
    await answer(openLoad(held, staleReload));

    // Wound 1's reload arrives last.
    await answer(staleReload);
    await Promise.all([wound1, pageLoad, wound2]);
    const vaultAfterStaleReload = vaultPilot(id)?.wounds;

    const wound3 = usePilotStore.getState().applyWound(id);
    await drain(held);
    await wound3;

    expect({
      vaultAfterStaleReload,
      vault: vaultPilot(id)?.wounds,
      sqlite: serverPilot(id)?.wounds,
    }).toEqual({ vaultAfterStaleReload: 2, vault: 3, sqlite: 3 });
  });

  it.each([
    ['the award save starts first', true],
    ['the award save starts after the wound reload is sent', false],
  ])(
    '(b) a wound reload handled before an award PUT lands keeps the award: %s',
    async (_label, awardFirst) => {
      const { held, pilotIds } = buildWorld(['Alpha']);
      const [id] = pilotIds;

      let awardSave: Promise<boolean> | undefined;
      if (awardFirst) awardSave = grantAward(id, 'award-june');
      const wound = usePilotStore.getState().applyWound(id);
      await flush();
      await answer(openPutOf(held, id, 'wounds'));
      const reload = openLoad(held);
      awardSave ??= grantAward(id, 'award-june');
      await flush();

      // The server handles the reload before the award PUT, then the PUT lands.
      await answer(reload);
      await answer(openPutOf(held, id, 'awards'));
      await drain(held);
      await Promise.all([wound, awardSave]);

      expect({
        vault: awardsOf(vaultPilot(id)),
        vaultWounds: vaultPilot(id)?.wounds,
        sqlite: awardsOf(serverPilot(id)),
        sqliteWounds: serverPilot(id)?.wounds,
      }).toEqual({
        vault: GRANTED,
        vaultWounds: 1,
        sqlite: GRANTED,
        sqliteWounds: 1,
      });
    },
  );

  it.each([
    ['answered before the PUT lands', true],
    ['handled before the PUT lands, answered after it', false],
  ])(
    '(c) a page-mount load during an in-flight award PUT keeps the award: %s',
    async (_label, answeredFirst) => {
      const { held, pilotIds } = buildWorld(['Alpha', 'Bravo']);
      const [id] = pilotIds;

      const awardSave = grantAward(id, 'award-june');
      const pageLoad = usePilotStore.getState().loadPilots();
      await flush();
      const load = openLoad(held);
      const put = openPutOf(held, id, 'awards');

      if (answeredFirst) {
        await answer(load);
        await answer(put);
      } else {
        await serve(load);
        await answer(put);
        await answer(load);
      }
      await Promise.all([awardSave, pageLoad]);

      expect({
        vault: awardsOf(vaultPilot(id)),
        sqlite: awardsOf(serverPilot(id)),
        vaultPilots: usePilotStore.getState().pilots.length,
      }).toEqual({ vault: GRANTED, sqlite: GRANTED, vaultPilots: 2 });
    },
  );

  it('(d) a load with nothing in flight replaces the list, awards included', async () => {
    const { held, pilotIds } = buildWorld(['Alpha', 'Bravo']);
    const [kept, deleted] = pilotIds;

    // An earlier award save has settled.
    const awardSave = grantAward(kept, 'award-june');
    await drain(held);
    await awardSave;

    // Another client deletes one pilot and rewrites the other's awards.
    getPilotRepository().delete(deleted);
    getPilotRepository().update(kept, {
      name: 'Alpha Prime',
      awards: [award('award-elsewhere')],
    });

    const pageLoad = usePilotStore.getState().loadPilots();
    await drain(held);
    await pageLoad;

    expect({
      ids: usePilotStore.getState().pilots.map((p) => p.id),
      name: vaultPilot(kept)?.name,
      awards: awardsOf(vaultPilot(kept)),
    }).toEqual({
      ids: [kept],
      name: 'Alpha Prime',
      awards: awardsOf(serverPilot(kept)),
    });
    expect(Object.keys(awardsOf(serverPilot(kept)))).toEqual([
      'award-elsewhere',
    ]);
  });

  it('(e) an older load answered first resolves only once the newer load has applied', async () => {
    const { held, pilotIds } = buildWorld(['Alpha', 'Bravo']);
    const [kept, deleted] = pilotIds;

    // The server handles a mount load, then another client deletes a pilot,
    // then a second load goes out.
    const olderLoad = usePilotStore.getState().loadPilots();
    await flush();
    const older = openLoad(held);
    await serve(older);
    getPilotRepository().delete(deleted);
    const newerLoad = usePilotStore.getState().loadPilots();
    await flush();
    const newer = openLoad(held, older);

    // A page that awaits the older load must not find the vault on its list.
    let olderResolved = false;
    void olderLoad.then(() => {
      olderResolved = true;
    });
    await answer(older);
    const resolvedBeforeNewer = olderResolved;
    await answer(newer);
    await Promise.all([olderLoad, newerLoad]);

    expect({
      resolvedBeforeNewer,
      ids: usePilotStore.getState().pilots.map((p) => p.id),
      isLoading: usePilotStore.getState().isLoading,
    }).toEqual({ resolvedBeforeNewer: false, ids: [kept], isLoading: false });
  });

  it.each([
    ['the reload is answered before the page load fails', true],
    ['the page load fails before the reload is answered', false],
  ])(
    '(f) a wound reload answered OK still applies when a later page load fails: %s',
    async (_label, reloadFirst) => {
      const { held, pilotIds } = buildWorld(['Alpha']);
      const [id] = pilotIds;

      const wound = usePilotStore.getState().applyWound(id);
      await flush();
      await answer(openPutOf(held, id, 'wounds'));
      const reload = openLoad(held);
      const pageLoad = usePilotStore.getState().loadPilots();
      await flush();
      const page = openLoad(held, reload);
      if (reloadFirst) {
        await answer(reload);
        await answerWith500(page);
      } else {
        await serve(reload);
        await answerWith500(page);
        await answer(reload);
      }
      await Promise.all([wound, pageLoad]);
      const afterFailure = {
        vault: vaultPilot(id)?.wounds,
        errorSet: usePilotStore.getState().error !== null,
        isLoading: usePilotStore.getState().isLoading,
      };

      // The next wound counts from the list the client had.
      const wound2 = usePilotStore.getState().applyWound(id);
      await drain(held);
      await wound2;

      expect({
        afterFailure,
        vault: vaultPilot(id)?.wounds,
        sqlite: serverPilot(id)?.wounds,
      }).toEqual({
        afterFailure: { vault: 1, errorSet: true, isLoading: false },
        vault: 2,
        sqlite: 2,
      });
    },
  );

  it('(g) an older load failing after a newer load applied sets no error', async () => {
    const { held } = buildWorld(['Alpha']);
    const olderLoad = usePilotStore.getState().loadPilots();
    await flush();
    const older = openLoad(held);
    const newerLoad = usePilotStore.getState().loadPilots();
    await flush();
    await answer(openLoad(held, older));

    older.done = true;
    older.fail(new TypeError('Failed to fetch'));
    await flush();
    await Promise.all([olderLoad, newerLoad]);

    expect({
      error: usePilotStore.getState().error,
      isLoading: usePilotStore.getState().isLoading,
    }).toEqual({ error: null, isLoading: false });
  });

  it('(h) a latest load that never answers is aborted after 15 s, and the older load waiting on it resolves', async () => {
    const timeouts = controlAbortTimeouts();
    const { held, pilotIds } = buildWorld(['Alpha', 'Bravo']);
    const [kept, deleted] = pilotIds;

    const olderLoad = usePilotStore.getState().loadPilots();
    await flush();
    const older = openLoad(held);
    getPilotRepository().delete(deleted);
    const latestLoad = usePilotStore.getState().loadPilots();
    await flush();
    const latest = openLoad(held, older);
    const olderState = track(olderLoad);
    const latestState = track(latestLoad);
    await answer(older);
    const settledWhileLatestOut = olderState.settled;
    // The older list applied, but the latest load still owns the spinner.
    const loadingWhileLatestOut = usePilotStore.getState().isLoading;

    // The bound expires: the store's abort timeout for the latest load fires.
    timeouts
      .find((t) => t.controller.signal === latest.signal)
      ?.controller.abort(new DOMException('signal timed out', 'TimeoutError'));
    await flush();

    expect({
      settledWhileLatestOut,
      loadingWhileLatestOut,
      olderSettled: olderState.settled,
      latestSettled: latestState.settled,
      error: usePilotStore.getState().error,
      isLoading: usePilotStore.getState().isLoading,
      ids: usePilotStore.getState().pilots.map((p) => p.id),
      bounds: timeouts
        .filter((t) =>
          [older.signal, latest.signal].includes(t.controller.signal),
        )
        .map((t) => t.ms),
    }).toEqual({
      settledWhileLatestOut: false,
      loadingWhileLatestOut: true,
      olderSettled: true,
      latestSettled: true,
      error:
        'The pilots could not be loaded. Check that MekStation is running, then try again.',
      isLoading: false,
      ids: [kept],
      bounds: [15_000, 15_000],
    });
  });

  it.each([
    ['fails', false],
    ['is answered', true],
  ])(
    '(i) resetPilotRequestsForTests detaches a load still out: nothing changes when it later %s',
    async (_label, answered) => {
      const { held } = buildWorld(['Alpha']);
      void usePilotStore.getState().loadPilots();
      await flush();
      const stale = openLoad(held);

      // The next test starts: its world is empty and nothing is loading.
      resetPilotRequestsForTests();
      usePilotStore.setState({ pilots: [], error: null, isLoading: false });

      if (answered) {
        await answer(stale);
      } else {
        stale.done = true;
        stale.fail(new TypeError('Failed to fetch'));
        await flush();
      }

      expect({
        pilots: usePilotStore.getState().pilots.length,
        error: usePilotStore.getState().error,
        isLoading: usePilotStore.getState().isLoading,
      }).toEqual({ pilots: 0, error: null, isLoading: false });
    },
  );
});
