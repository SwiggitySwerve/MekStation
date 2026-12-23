/**
 * Row 2.3.44: an award a day grants in the vault before its save is sent must
 * survive a pilot list load answered in between.
 *
 * The awards processor writes a day's grants to the vault (the authoritative
 * `IPilot.awards`) in memory; the save is sent only once the day stands
 * (persistDayAwardGrants). A co-op day waits on the host's answer, and then on
 * the day's campaign save, before it stands. On main a list load answered in
 * that window replaced the vault's awards with the server's, which lacked the
 * grant, and the later save PUT the vault without it: the award was lost from
 * the vault and SQLite alike.
 *
 * The awards processor, the stores and the day commit are the real ones.
 * Pilot requests go to the real Pages Router handlers over the real
 * `PilotService` / `PilotRepository` on in-memory SQLite, each held until the
 * test serves and answers it (heldPilotRequests). Campaign requests go to a
 * small versioned record stub; the co-op host answers only when the test says
 * so. No sleeps.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  DayPhase,
  getDayPipeline,
  type IDayProcessor,
} from '@/lib/campaign/dayPipeline';
import { createAutoAwardsProcessor } from '@/lib/campaign/processors';
import { getPilotRepository } from '@/services/pilots';
import {
  answer,
  awardsOf,
  controlAbortTimeouts,
  createVaultPilot,
  drain,
  flush,
  open,
  openPut,
  serve,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { usePilotStore } from '@/stores/usePilotStore';
import { markUnsavedPilotAwards } from '@/stores/usePilotStore.api';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  buildDayWorld,
  loadServedNow,
  pilotPuts,
  resetDayWorld,
  type DayWorldMode,
} from './campaignDayWorld.test-helpers';

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const JUNE_1 = new Date('3025-06-01T00:00:00Z');
const MATCH_ID = 'match-award-window';

/** An award another client stored for the pilot, which the vault lacks. */
const ELSEWHERE = {
  awardId: 'award-from-elsewhere',
  earnedAt: '3025-05-01T00:00:00.000Z',
  context: { campaignId: 'another-campaign' },
  timesEarned: 1,
};

const rosterEntry = (pilotId: string): ICampaignRosterEntry => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 10,
  campaignMissions: 0,
  hireDate: new Date('3020-01-01T00:00:00Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
});

const resetWorld = resetDayWorld;

/**
 * A campaign on 1 June whose one vault pilot qualifies for monthly kill
 * awards, with only the real awards processor registered.
 */
const buildWorld = (mode: DayWorldMode) =>
  buildDayWorld(mode, {
    matchId: MATCH_ID,
    date: JUNE_1,
    processor: autoAwardsProcessor,
    rosterEntry,
  });

/** Another client stores an award for the pilot that the vault lacks. */
function awardElsewhere(pilotId: string): void {
  const pilot = serverPilot(pilotId);
  const result = getPilotRepository().update(pilotId, {
    awards: [...(pilot?.awards ?? []), ELSEWHERE],
  });
  if (!result.success) throw new Error(result.error);
}

const awardIds = (pilotId: string) => ({
  vault: Object.keys(awardsOf(vaultPilot(pilotId))).sort(),
  sqlite: Object.keys(awardsOf(serverPilot(pilotId))).sort(),
});

/**
 * A later load replaces the vault's awards from SQLite: the pilot is not
 * held as "awards changing" any more.
 */
async function expectNextLoadReplacesFromSqlite(
  held: HeldRequest[],
  pilotId: string,
): Promise<void> {
  awardElsewhere(pilotId);
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
  const { vault, sqlite } = awardIds(pilotId);
  expect({ vault }).toEqual({ vault: sqlite });
  expect(vault).toContain(ELSEWHERE.awardId);
}

// =============================================================================
// Tests
// =============================================================================

describe('row 2.3.44: a day grant survives a list load before its save is sent', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(a) co-op: a load answered while the host has not answered keeps the grant, and the save stores it', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');

    const pending = store.getState().advanceDay();
    await flush();
    expect(host.sent.map((i) => i.kind)).toEqual(['AdvanceDay']);
    const granted = awardIds(pilotId).vault;
    expect(granted.length).toBeGreaterThan(0);
    expect(awardIds(pilotId).sqlite).toEqual([]);

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;
    expect({ afterLoad: awardIds(pilotId).vault }).toEqual({
      afterLoad: granted,
    });

    host.commit();
    expect(await pending).not.toBeNull();
    // A load sent once the PUT is out, handled before it lands and answered
    // after: the pilot is still in the award save chain until it settles.
    const late = await loadServedNow(held);
    await answer(openPut(held, pilotId));
    await answer(late.get);
    await late.load;
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: granted, sqlite: granted });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it("(a2) co-op: a load answered while the host-committed day's campaign save is out keeps the grant", async () => {
    const { store, held, server, host, pilotId } = await buildWorld('liveHost');

    const pending = store.getState().advanceDay();
    await flush();
    const granted = awardIds(pilotId).vault;
    server.holdPuts = true;
    host.commit();
    await flush();
    expect(server.heldPuts).toHaveLength(1);

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    server.heldPuts[0]('ok');
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: granted, sqlite: granted });
  });

  it('(a3) co-op: a load sent before the day and answered while the host has not answered keeps the grant', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');
    const { load, get } = await loadServedNow(held);

    const pending = store.getState().advanceDay();
    await flush();
    const granted = awardIds(pilotId).vault;
    expect(granted.length).toBeGreaterThan(0);
    await answer(get);
    await load;

    host.commit();
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: granted, sqlite: granted });
  });

  it('(b) co-op rollback: a refused day drops its grant from the vault, sends no award PUT, and clears the mark', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');

    const pending = store.getState().advanceDay();
    await flush();
    expect(awardIds(pilotId).vault.length).toBeGreaterThan(0);

    // One load answered inside the window, one sent inside it and answered
    // after the refusal.
    const before = await loadServedNow(held);
    await answer(before.get);
    await before.load;
    const after = await loadServedNow(held);

    host.refuse();
    expect(await pending).toBeNull();
    await answer(after.get);
    await after.load;
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('(c1) single player: the save is sent in the same call that grants, so no load can land between them', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    // A load handled before the day and answered after it.
    const { load, get } = await loadServedNow(held);

    expect(store.getState().advanceDay()).not.toBeNull();
    // No tick has passed: the award PUT is already out.
    expect(open(held, 'PUT').map((r) => r.path)).toEqual([
      `/api/pilots/${pilotId}`,
    ]);
    const granted = awardIds(pilotId).vault;
    expect(granted.length).toBeGreaterThan(0);

    await answer(get);
    await load;
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: granted, sqlite: granted });
  });

  it('(c2) co-op without a live host (commitDay): a load answered while the day save is out keeps the grant', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(server.heldPuts).toHaveLength(1);
    const granted = awardIds(pilotId).vault;
    expect(granted.length).toBeGreaterThan(0);
    expect(open(held, 'PUT')).toEqual([]);

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    server.heldPuts[0]('ok');
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: granted, sqlite: granted });
  });

  it('(c2 rollback) co-op without a live host: a refused day save drops the grant and clears the mark', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(awardIds(pilotId).vault.length).toBeGreaterThan(0);

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    server.heldPuts[0]('fail');
    expect(await pending).toBeNull();
    server.holdPuts = false;
    await drain(held);

    expect(awardIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('(d) a load with no grant pending still replaces the vault awards from the server', async () => {
    const { held, pilotId } = await buildWorld('single');
    usePilotStore.setState((state) => ({
      pilots: state.pilots.map((p) => ({
        ...p,
        awards: [{ ...ELSEWHERE, awardId: 'vault-only' }],
      })),
    }));

    const load = usePilotStore.getState().loadPilots();
    await drain(held);
    await load;

    expect(awardIds(pilotId)).toEqual({ vault: [], sqlite: [] });
  });

  it.each(['succeeds', 'fails', 'aborts'] as const)(
    '(e) once the save %s, the next load replaces the vault awards from SQLite',
    async (outcome) => {
      const timeouts = controlAbortTimeouts();
      const { store, held, host, pilotId } = await buildWorld('liveHost');
      const pending = store.getState().advanceDay();
      await flush();
      const granted = awardIds(pilotId).vault;
      host.commit();
      expect(await pending).not.toBeNull();

      const put = openPut(held, pilotId);
      if (outcome === 'succeeds') {
        await answer(put);
      } else if (outcome === 'fails') {
        await serve(put);
        put.done = true;
        put.fail(new TypeError('Failed to fetch'));
      } else {
        timeouts
          .find((t) => t.controller.signal === put.signal)
          ?.controller.abort(
            new DOMException('signal timed out', 'TimeoutError'),
          );
      }
      await flush();

      expect(awardIds(pilotId).sqlite).toEqual(
        outcome === 'aborts' ? [] : granted,
      );
      await expectNextLoadReplacesFromSqlite(held, pilotId);
    },
  );
});

/**
 * A processor whose event makes convertToLegacyDayReport throw (a
 * turnover_departure with no data): processDay completes with the grant in
 * the vault, then computeDay throws before it records the pipeline's writes.
 */
const malformedEventProcessor: IDayProcessor = {
  id: 'malformed-event',
  phase: DayPhase.EVENTS,
  displayName: 'Malformed event',
  process: (campaign) => ({
    campaign,
    events: [
      { type: 'turnover_departure', description: 'x', severity: 'info' },
    ],
  }),
};

describe('row 2.3.44: a day that throws before its writes are recorded clears the mark', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('single player: the day is rolled back, the grant dropped, and the next load replaces from SQLite', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    getDayPipeline().register(malformedEventProcessor);

    expect(store.getState().advanceDay()).toBeNull();
    expect(awardIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(open(held, 'PUT')).toEqual([]);

    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('co-op: computeDay throws before AdvanceDay is sent; the next load replaces from SQLite', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');
    getDayPipeline().register(malformedEventProcessor);

    expect(await store.getState().advanceDay()).toBeNull();
    expect(host.sent).toEqual([]);
    expect(awardIds(pilotId)).toEqual({ vault: [], sqlite: [] });

    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });
});

const EARLIER = {
  awardId: 'earlier-unsaved',
  earnedAt: '3025-05-15T00:00:00.000Z',
  context: { campaignId: 'campaign-earlier' },
  timesEarned: 1,
};

/**
 * Give `pilotId` (added to the vault if absent) an award no save carries,
 * marked unsaved, before the advance begins: what a grant left pending looks
 * like to the rollback.
 */
function earlierUnsavedGrant(pilotId: string): void {
  const inVault = usePilotStore.getState().pilots.some((p) => p.id === pilotId);
  const base = inVault ? vaultPilot(pilotId) : serverPilot(pilotId);
  if (!base) throw new Error(`expected pilot ${pilotId}`);
  const withEarlier = { ...base, awards: [...(base.awards ?? []), EARLIER] };
  usePilotStore.setState((state) => ({
    pilots: inVault
      ? state.pilots.map((p) => (p.id === pilotId ? withEarlier : p))
      : [...state.pilots, withEarlier],
  }));
  markUnsavedPilotAwards([pilotId]);
}

/** Store ELSEWHERE in SQLite for each pilot, then run one load to the end. */
async function loadAfterElsewhere(
  held: HeldRequest[],
  pilotIds: readonly string[],
): Promise<void> {
  pilotIds.forEach(awardElsewhere);
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
}

describe('row 2.3.44: a rollback clears only the marks of the pilots the advance granted to', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('single player, a throw before the writes are recorded: an earlier mark on another pilot survives', async () => {
    const { store, held, pilotId } = await buildWorld('single');
    const bravo = createVaultPilot('Bravo');
    earlierUnsavedGrant(bravo);
    getDayPipeline().register(malformedEventProcessor);

    expect(store.getState().advanceDay()).toBeNull();
    expect(awardIds(pilotId).vault).toEqual([]);
    expect(awardIds(bravo).vault).toEqual([EARLIER.awardId]);

    await loadAfterElsewhere(held, [pilotId, bravo]);
    // Alpha's grant was this attempt's: replaced from SQLite.
    expect(awardIds(pilotId).vault).toEqual([ELSEWHERE.awardId]);
    // Bravo's mark was not this attempt's: the vault's awards are kept.
    expect(awardIds(bravo)).toEqual({
      vault: [EARLIER.awardId],
      sqlite: [ELSEWHERE.awardId],
    });
  });

  it('co-op with a live host, a throw before the writes are recorded: an earlier mark on another pilot survives', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');
    const bravo = createVaultPilot('Bravo');
    earlierUnsavedGrant(bravo);
    getDayPipeline().register(malformedEventProcessor);

    expect(await store.getState().advanceDay()).toBeNull();
    expect(host.sent).toEqual([]);

    await loadAfterElsewhere(held, [pilotId, bravo]);
    expect(awardIds(pilotId).vault).toEqual([ELSEWHERE.awardId]);
    expect(awardIds(bravo).vault).toEqual([EARLIER.awardId]);
  });

  it('co-op with a live host, the host refuses: an earlier mark on another pilot survives', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');
    const bravo = createVaultPilot('Bravo');
    earlierUnsavedGrant(bravo);

    const pending = store.getState().advanceDay();
    await flush();
    expect(awardIds(pilotId).vault.length).toBeGreaterThan(0);
    host.refuse();
    expect(await pending).toBeNull();

    await loadAfterElsewhere(held, [pilotId, bravo]);
    expect(awardIds(pilotId).vault).toEqual([ELSEWHERE.awardId]);
    expect(awardIds(bravo).vault).toEqual([EARLIER.awardId]);
  });
});
