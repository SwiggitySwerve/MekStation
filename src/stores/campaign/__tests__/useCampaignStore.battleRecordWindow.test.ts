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

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';

import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import {
  applyPostBattle,
  postBattleProcessor,
} from '@/lib/campaign/processors/postBattleProcessor';
import { getPilotRepository } from '@/services/pilots';
import {
  answer,
  drain,
  flush,
  open,
  openPut,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  buildDayWorld,
  loadServedNow,
  pilotPuts,
  resetDayWorld,
  type DayWorldMode,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const JUNE_10 = new Date('3025-06-10T00:00:00Z');
const MATCH_ID = 'match-record-window';
const BATTLE = 'battle-1';

const rosterEntry = (pilotId: string): ICampaignRosterEntry => ({
  pilotId,
  pilotName: pilotId,
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: new Date('3020-01-01T00:00:00Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
});

/** A campaign battle in which the vault pilot scored two kills. */
function battleOutcome(pilotId: string): ICombatOutcome {
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId: BATTLE,
    contractId: 'contract-1',
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId: BATTLE,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 4,
      units: [
        {
          unitId: 'unit-alpha',
          side: GameSide.Player,
          designation: 'Alpha',
          damageDealt: 30,
          damageReceived: 8,
          kills: 2,
          heatProblems: 0,
          physicalAttacks: 0,
          xpPending: true,
        },
      ],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      {
        unitId: 'unit-alpha',
        pilotRef: pilotId,
        side: GameSide.Player,
        destroyed: false,
        finalStatus: UnitFinalStatus.Damaged,
        armorRemaining: { CT: 20 },
        internalsRemaining: { CT: 10 },
        destroyedLocations: [],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
    ],
    capturedAt: '2026-12-11T10:00:00Z',
  });
}

/** A campaign with the battle queued for the vault pilot. */
async function buildWorld(mode: DayWorldMode) {
  const world = await buildDayWorld(mode, {
    matchId: MATCH_ID,
    date: JUNE_10,
    processor: postBattleProcessor,
    rosterEntry,
  });
  const outcome = battleOutcome(world.pilotId);
  const campaign = world.store.getState().campaign!;
  world.store.setState({
    pendingBattleOutcomes: [outcome],
    campaign: { ...campaign, pendingBattleOutcomes: [outcome] },
  });
  return { ...world, outcome };
}

const matchIds = (records: readonly IPilotBattleRecord[] | undefined) =>
  (records ?? []).map((r) => r.matchId);

const recordIds = (pilotId: string) => ({
  vault: matchIds(vaultPilot(pilotId)?.battleRecords),
  sqlite: matchIds(serverPilot(pilotId)?.battleRecords),
});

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

/**
 * Another client stores a record SQLite has and the vault lacks; a later load
 * replaces the vault's records from SQLite (the pilot is no longer marked).
 */
async function expectNextLoadReplacesFromSqlite(
  held: HeldRequest[],
  pilotId: string,
): Promise<void> {
  const pilot = serverPilot(pilotId);
  getPilotRepository().update(pilotId, {
    battleRecords: [...(pilot?.battleRecords ?? []), ELSEWHERE],
  });
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
  const { vault, sqlite } = recordIds(pilotId);
  expect({ vault }).toEqual({ vault: sqlite });
  expect(vault).toContain(ELSEWHERE.matchId);
}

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

  it('T5 co-op host: a load answered before the host answers keeps the record, and the save stores it', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');

    const pending = store.getState().advanceDay();
    await flush();
    expect(host.sent.map((i) => i.kind)).toEqual(['AdvanceDay']);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [] });

    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);

    host.commit();
    expect(await pending).not.toBeNull();
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });
    expect(pilotPuts(held, pilotId)).toHaveLength(1);
  });

  it('T5 co-op host refusal: the record is dropped even after a load replaced the vault, and the mark clears', async () => {
    const { store, held, host, pilotId } = await buildWorld('liveHost');

    const pending = store.getState().advanceDay();
    await flush();
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);
    // A load answered inside the window replaces the vault list, so the
    // rollback takes only this attempt's writes back, pilot by pilot.
    const { load, get } = await loadServedNow(held);
    await answer(get);
    await load;

    host.refuse();
    expect(await pending).toBeNull();
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
    await expectNextLoadReplacesFromSqlite(held, pilotId);
  });

  it('T5 co-op host timeout-style refusal of the campaign save drops the record too', async () => {
    const { store, held, server, pilotId } = await buildWorld('coop');
    server.holdPuts = true;

    const pending = store.getState().advanceDay();
    await flush();
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);

    server.heldPuts[0]('fail');
    expect(await pending).toBeNull();
    server.holdPuts = false;
    await drain(held);

    expect(recordIds(pilotId)).toEqual({ vault: [], sqlite: [] });
    expect(pilotPuts(held, pilotId)).toEqual([]);
  });
});

/**
 * A reload after the campaign save failed: the client starts again from what
 * the server holds - the campaign with the battle still pending (its save
 * never landed), the roster as it was, and the pilot list from SQLite.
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
  useCampaignRosterStore.setState({ pilots: [rosterEntry(pilotId)] });
  usePilotStore.setState({ pilots: [] });
  const load = usePilotStore.getState().loadPilots();
  await drain(held);
  await load;
}

describe('PR3a: outside the pipeline the record is saved at once, and a re-apply never doubles it (T8)', () => {
  beforeEach(resetDayWorld);
  afterEach(resetDayWorld);

  it('review page apply: saved at once; campaign save fails, reload, re-apply: still one record', async () => {
    const world = await buildWorld('single');
    const { store, held, outcome, pilotId } = world;

    // What review.tsx handleApply does.
    applyPostBattle(outcome, store.getState().campaign!);
    expect(openPut(held, pilotId)).toBeDefined();
    await drain(held);
    expect(recordIds(pilotId)).toEqual({ vault: [BATTLE], sqlite: [BATTLE] });

    await reloadAfterFailedCampaignSave(world);
    expect(recordIds(pilotId).vault).toEqual([BATTLE]);

    applyPostBattle(outcome, store.getState().campaign!);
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
