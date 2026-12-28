/**
 * Test-only world for day-advance races over the pilot vault: the real day
 * commit, campaign store and persistence wiring, with one chosen day
 * processor registered. Pilot requests go to the real Pages Router handlers
 * over the real `PilotService` / `PilotRepository` on in-memory SQLite, each
 * held until the test serves and answers it (heldPilotRequests). Campaign
 * requests go to a small versioned record stub, which holds its answer to a
 * save when the test says so. No sleeps.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  getDayPipeline,
  _resetDayPipeline,
  type IDayProcessor,
} from '@/lib/campaign/dayPipeline';
import {
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from '@/lib/campaign/processors';
import { createPostBattleProcessor } from '@/lib/campaign/processors/postBattleProcessor';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import {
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
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { resetCampaignPilotRecordsForTests } from '@/stores/campaign/campaignPilotRecords';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { answerCampaignRequest } from './fakeCampaignRecord.test-helpers';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

export interface ICampaignServer {
  record: SerializedCampaign | null;
  /** While set, each campaign PUT waits until the test releases it. */
  holdPuts: boolean;
  /** Release the held campaign PUTs, in order: 'ok' stores, 'fail' is a 500. */
  readonly heldPuts: ((mode: 'ok' | 'fail') => void)[];
}

/** Campaign requests go to `server`; pilot requests stay held. */
function routeCampaignRequests(server: ICampaignServer): void {
  const pilotFetch = global.fetch;
  global.fetch = jest.fn(
    async (url: unknown, init?: { method?: string; body?: string }) => {
      const path = String(url);
      if (!path.startsWith('/api/campaigns/')) {
        return pilotFetch(url as string, init as RequestInit);
      }
      if (init?.method === 'PUT' && server.holdPuts) {
        const mode = await new Promise<'ok' | 'fail'>((release) =>
          server.heldPuts.push(release),
        );
        if (mode === 'fail') return jsonResponse(500, { error: 'refused' });
      }
      return answerCampaignRequest(server, init, true);
    },
  ) as unknown as typeof fetch;
}

// =============================================================================
// World
// =============================================================================

export function resetDayWorld(): void {
  uninstallCampaignPersistenceWiring();
  jest.restoreAllMocks();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  _resetCampaignSyncTransportsForTest();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({
    pilots: [],
    error: null,
    isLoading: false,
    vaultLoaded: false,
  });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  clientSafeStorage.removeItem('campaign-store');
  resetPilotRequestsForTests();
  resetCampaignPilotRecordsForTests();
}

export type DayWorldMode = 'single' | 'coop';

export interface IDayWorldOptions {
  readonly matchId: string;
  readonly date: Date;
  /** The one day processor registered. */
  readonly processor: IDayProcessor;
  /** The vault pilot's roster entry in the campaign. */
  readonly rosterEntry: (pilotId: string) => ICampaignRosterEntry;
}

/**
 * A campaign on `date` with one vault pilot on its roster and only
 * `processor` registered. `coop` makes it a saved co-op host campaign, whose
 * day waits for its save (advanceCoopDay).
 */
export async function buildDayWorld(
  mode: DayWorldMode,
  options: IDayWorldOptions,
) {
  getSQLiteService({ path: ':memory:' }).initialize();
  const pilotId = createVaultPilot('Alpha');
  const held = holdPilotRequests();
  const server: ICampaignServer = {
    record: null,
    holdPuts: false,
    heldPuts: [],
  };
  routeCampaignRequests(server);
  const store = getCampaignStore();
  store.getState().createCampaign(
    'Award Window Co.',
    'mercenary',
    undefined,
    mode === 'single'
      ? undefined
      : {
          coopSession: createHostCoopSession('ROOM-AW', options.matchId),
        },
  );
  const campaign = store.getState().campaign;
  if (!campaign) throw new Error('expected a campaign in the store');
  store.setState({
    campaign: {
      ...campaign,
      currentDate: options.date,
      options: {
        ...campaign.options,
        automaticAwards: true,
        autoAwardConfig: createDefaultAutoAwardConfig(),
      },
    },
  });
  useCampaignRosterStore.getState().initRoster(campaign.id);
  useCampaignRosterStore.getState().addPilot(options.rosterEntry(pilotId));
  const pilot = serverPilot(pilotId);
  if (!pilot) throw new Error(`expected pilot ${pilotId} in SQLite`);
  usePilotStore.setState({ pilots: [pilot], vaultLoaded: true });
  if (mode !== 'single') {
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().markDirty();
    await useCampaignPersistenceStore.getState().saveCampaign();
  }
  registerBuiltinProcessors(campaignDayStores);
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
  pipeline.register(options.processor);
  return { store, held, server, pilotId };
}

/** Send a pilot list load and let the server handle it now (from SQLite). */
export async function loadServedNow(
  held: HeldRequest[],
): Promise<{ load: Promise<void>; get: HeldRequest }> {
  const load = usePilotStore.getState().loadPilots();
  await flush();
  const gets = open(held, 'GET');
  const get = gets[gets.length - 1];
  await serve(get);
  return { load, get };
}

export const pilotPuts = (
  held: HeldRequest[],
  pilotId: string,
): HeldRequest[] =>
  held.filter((r) => r.method === 'PUT' && r.path === `/api/pilots/${pilotId}`);

// =============================================================================
// One queued campaign battle for the vault pilot
// =============================================================================

const JUNE_10 = new Date('3025-06-10T00:00:00Z');
const MATCH_ID = 'match-record-window';
export const BATTLE = 'battle-1';

/** The vault pilot's roster entry: no tallies, no XP yet. */
export const battleRosterEntry = (pilotId: string): ICampaignRosterEntry => ({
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
export function battleOutcome(pilotId: string): ICombatOutcome {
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

/** A campaign with the battle queued for the vault pilot, saved if co-op. */
export async function buildBattleWorld(mode: DayWorldMode) {
  const world = await buildDayWorld(mode, {
    matchId: MATCH_ID,
    date: JUNE_10,
    processor: postBattleProcessor,
    rosterEntry: battleRosterEntry,
  });
  const outcome = battleOutcome(world.pilotId);
  const campaign = world.store.getState().campaign!;
  world.store.setState({
    pendingBattleOutcomes: [outcome],
    campaign: { ...campaign, pendingBattleOutcomes: [outcome] },
  });
  if (mode === 'coop') {
    await useCampaignPersistenceStore.getState().saveCampaign();
  }
  return { ...world, outcome };
}

/** Career record ids for the pilot in the vault and in SQLite. */
export const recordIds = (pilotId: string) => ({
  vault: (vaultPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
  sqlite: (serverPilot(pilotId)?.battleRecords ?? []).map((r) => r.matchId),
});

/** The battle queued for the vault pilot, on a page where the vault never loaded. */
export async function buildUnloadedWorld() {
  const world = await buildBattleWorld('single');
  usePilotStore.setState({ pilots: [], vaultLoaded: false });
  return world;
}

/**
 * A reload after the campaign save failed: the client starts again from what
 * the server holds - the campaign with the battle still pending (its save
 * never landed), the roster as it was, and the pilot list from SQLite.
 */
export async function reloadAfterFailedCampaignSave(
  world: Awaited<ReturnType<typeof buildBattleWorld>>,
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

/**
 * Another client stores `item`, which SQLite has and the vault lacks: the next
 * load replaces the vault's list from SQLite (the pilot is no longer held).
 * Without `keepStored` the stored list becomes `item` alone, so the load must
 * also drop what the vault held before.
 */
export const nextLoadReplacesFromSqlite =
  <K extends 'awards' | 'battleRecords'>(
    field: K,
    item: NonNullable<IPilot[K]>[number],
    keepStored = true,
  ) =>
  async (held: HeldRequest[], pilotId: string): Promise<void> => {
    const kept = keepStored ? (serverPilot(pilotId)?.[field] ?? []) : [];
    const stored = [...kept, item];
    const result = getPilotRepository().update(pilotId, { [field]: stored });
    if (!result.success) throw new Error(result.error);
    const load = usePilotStore.getState().loadPilots();
    await drain(held);
    await load;
    const vault = vaultPilot(pilotId)?.[field];
    // The load's drain can store more, so a kept list is compared after it.
    expect(vault).toEqual(keepStored ? serverPilot(pilotId)?.[field] : [item]);
    expect(vault).toContainEqual(item);
  };
