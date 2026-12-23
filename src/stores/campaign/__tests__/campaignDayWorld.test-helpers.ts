/**
 * Test-only world for day-advance races over the pilot vault: the real day
 * commit, campaign store and persistence wiring, with one chosen day
 * processor registered. Pilot requests go to the real Pages Router handlers
 * over the real `PilotService` / `PilotRepository` on in-memory SQLite, each
 * held until the test serves and answers it (heldPilotRequests). Campaign
 * requests go to a small versioned record stub; the co-op host answers only
 * when the test says so. No sleeps.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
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
import { resetPilotRepository, resetPilotService } from '@/services/pilots';
import {
  createVaultPilot,
  flush,
  holdPilotRequests,
  jsonResponse,
  open,
  serve,
  serverPilot,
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
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

const DAY_MS = 24 * 60 * 60 * 1000;

// =============================================================================
// Campaign record stub: the item route's version compare-and-swap and read
// =============================================================================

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
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method !== 'PUT') {
        return server.record
          ? jsonResponse(200, server.record)
          : jsonResponse(404, {});
      }
      const mode = server.holdPuts
        ? await new Promise<'ok' | 'fail'>((release) =>
            server.heldPuts.push(release),
          )
        : 'ok';
      if (mode === 'fail') return jsonResponse(500, { error: 'refused' });
      const body = JSON.parse(init?.body ?? '{}') as {
        envelope: SerializedCampaign;
        baseVersion: number;
      };
      const current = server.record?.version ?? 0;
      if (body.baseVersion !== current) {
        return jsonResponse(409, {
          kind: 'conflict',
          reason: 'base-state-unavailable',
          recoveryAction: 'resync-to-active-head',
          conflictingFields: [],
          currentVersion: current,
          current: server.record,
        });
      }
      server.record = { ...body.envelope, version: current + 1 };
      return jsonResponse(200, server.record);
    },
  ) as unknown as typeof fetch;
}

// =============================================================================
// A co-op host that answers AdvanceDay only when the test says so
// =============================================================================

export interface IControlledHost {
  readonly transport: ICampaignSyncTransport;
  readonly sent: ICampaignIntent[];
  /**
   * The host commits the AdvanceDay as the real one does: the record moves a
   * day and a version and owes that day's work, then the intent is acked.
   */
  readonly commit: () => void;
  /** The host refuses the AdvanceDay with an Error frame. */
  readonly refuse: () => void;
}

function controlledHost(
  server: ICampaignServer,
  matchId: string,
): IControlledHost {
  const handlers = new Set<(message: IServerMessage) => void>();
  const sent: ICampaignIntent[] = [];
  const emit = (message: IServerMessage): void =>
    [...handlers].forEach((handler) => handler(message));
  return {
    sent,
    commit: () => {
      const record = server.record as SerializedCampaign;
      server.record = {
        ...record,
        version: record.version + 1,
        body: {
          ...record.body,
          currentDate: new Date(
            Date.parse(record.body.currentDate) + DAY_MS,
          ).toISOString(),
          owedDayWork: [
            ...(record.body.owedDayWork ?? []),
            record.body.currentDate,
          ],
        },
      };
      const ts = new Date().toISOString();
      emit({
        kind: 'CampaignEvent',
        matchId,
        ts,
        event: {
          sequence: 3,
          campaignId: sent[sent.length - 1].campaignId,
          ts,
          authorPlayerId: 'host-player',
          type: 'CampaignDayAdvanced',
          scope: 'campaign',
          payload: { newDay: sent.length },
        },
      } as IServerMessage);
      emit({
        kind: 'IntentAck',
        matchId,
        ts,
        intentId: sent[sent.length - 1].intentId,
      } as IServerMessage);
    },
    refuse: () =>
      emit({
        kind: 'Error',
        intentId: sent[sent.length - 1].intentId,
        code: 'INVALID_INTENT',
        reason: 'not now',
      } as unknown as IServerMessage),
    transport: {
      matchId,
      playerId: 'host-player',
      role: 'host',
      sendProposal: jest.fn(),
      sendDecision: jest.fn(),
      sendParticipation: jest.fn(),
      sendHostIntent: (intent) => {
        sent.push(intent as ICampaignIntent);
      },
      onFrame: (handler) => {
        handlers.add(handler);
        return () => {
          handlers.delete(handler);
        };
      },
      onError: () => () => undefined,
      close: jest.fn(),
      lastSeq: () => -1,
    },
  };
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

export type DayWorldMode = 'single' | 'coop' | 'liveHost';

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
 * `processor` registered. `coop` makes it a saved co-op host campaign;
 * `liveHost` also registers a host transport, so the day goes through the
 * host (advanceCoopDayThroughHost); without it a co-op day runs locally and
 * its save is asynchronous (commitDay).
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
  usePilotStore.setState({ pilots: [pilot] });
  if (mode !== 'single') {
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().markDirty();
    await useCampaignPersistenceStore.getState().saveCampaign();
  }
  registerBuiltinProcessors(campaignDayStores);
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
  pipeline.register(options.processor);
  const host = controlledHost(server, options.matchId);
  if (mode === 'liveHost') registerCampaignSyncTransport(host.transport);
  return { store, held, server, host, pilotId };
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

/** A campaign with the battle queued for the vault pilot. */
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
  return { ...world, outcome };
}
