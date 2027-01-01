/**
 * The co-op host's day advance in its browser: the day is computed, and one
 * save carries its date and its work. A day that is refused, fails or loses
 * its reply is either whole or not there at all, and never runs twice.
 *
 * The day is stubbed with processors that write the stores the built-in ones
 * write (the roster, the pilot vault, the battle ledgers), so the
 * expectations pin how many times each write lands. What the server does with
 * the save is in campaignPutDayAdvance.test.ts.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';
import type { IPilot } from '@/types/pilot';

import { refreshSavedRecordAfterCommit } from '@/components/campaign/coop/campaignCoopSurfaceHelpers';
import { toast } from '@/components/shared/Toast';
import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import {
  _resetCampaignSyncTransportsForTest,
  campaignEventFromMessage,
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  DayPhase,
  getDayPipeline,
  _resetDayPipeline,
  type IDayEvent,
  type IDayProcessor,
} from '@/lib/campaign/dayPipeline';
import { withPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import {
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from '@/lib/campaign/processors';
import { createRefitProcessor } from '@/lib/campaign/processors/refitProcessor';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { loadStarMap } from '@/lib/starmap/starMap';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { installServerCampaign } from '@/stores/campaign/campaignStoreAccessor';
import { matchesSavedDay } from '@/stores/campaign/dayAdvanceSnapshot';
import { dropLostDayAwards } from '@/stores/campaign/lostDayAwards';
import { saveTrade } from '@/stores/campaign/saveTrade';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { RefitClass, type IRefitOrder } from '@/types/campaign/Refit';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { battleWithoutUnits } from './battleWithoutUnits.test-helpers';
import { jsonResponse } from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const MATCH_ID = 'match-t6-coop';
const DAY_MS = 24 * 60 * 60 * 1000;
const PILOT_ID = 'p1';
const VAULT_ID = 'v1';

// Stub server: the campaign item route (version compare-and-swap) and the
// pilot routes the vault's award PUT and reload use.

interface IFakeServer {
  record: SerializedCampaign | null;
  /** 'fail' refuses every campaign PUT. */
  putMode: 'ok' | 'fail';
  /** 'fail' makes every campaign GET reject, as a dropped connection does. */
  getMode: 'ok' | 'fail';
  /** Runs before a campaign PUT is judged (another writer landing first). */
  onCampaignPut?: () => void;
  /** Runs before a campaign GET is answered. */
  onCampaignGet?: () => void;
  /**
   * How many campaign PUTs to refuse for want of a credential (the typed
   * 401 refusal the persistence layer keeps pending: a recoverable save).
   */
  credentialRefusals?: number;
  /** The days each campaign PUT asked to move the date by, if any, in order. */
  readonly daysAsked: number[];
  /**
   * Runs before a PUT that moves the date is judged. It can refuse it with a
   * code, or let it land and drop the answer.
   */
  onDaySave?: () => 'lose reply' | { readonly refuse: string } | void;
  /** Every request, in order, as `METHOD url`. */
  readonly requests: string[];
  /** A pilot PUT is stored at once and answered after this. */
  pilotAnswer?: Promise<void>;
  /** The server's pilot rows. */
  readonly pilots: Map<string, IPilot>;
}

function stubServer(server: IFakeServer): void {
  global.fetch = jest.fn(
    async (url: unknown, init?: { method?: string; body?: string }) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const path = String(url);
      server.requests.push(`${method} ${path}`);
      if (path === '/api/pilots' && method === 'GET') {
        const pilots = [...server.pilots.values()];
        return jsonResponse(200, { pilots, count: pilots.length });
      }
      const pilotMatch = /^\/api\/pilots\/([^/]+)$/.exec(path);
      if (pilotMatch && method === 'PUT') {
        const current = server.pilots.get(pilotMatch[1]);
        if (!current) return jsonResponse(404, { success: false });
        const updates = JSON.parse(init?.body ?? '{}') as Partial<IPilot>;
        server.pilots.set(pilotMatch[1], {
          ...current,
          ...updates,
          ...withPilotRecords(current, updates),
        });
        await server.pilotAnswer;
        return jsonResponse(200, { success: true });
      }
      if (method === 'PUT') {
        server.onCampaignPut?.();
        if ((server.credentialRefusals ?? 0) > 0) {
          server.credentialRefusals = (server.credentialRefusals ?? 0) - 1;
          return jsonResponse(401, {
            error: 'refused',
            kind: 'refused',
            code: 'HOST_SESSION_EXPIRED',
            reason: 'expired',
            matchId: MATCH_ID,
          });
        }
        if (server.putMode === 'fail') {
          return jsonResponse(500, { error: 'refused' });
        }
        const body = JSON.parse(init?.body ?? '{}') as {
          envelope: SerializedCampaign;
          baseVersion: number;
          pilotRecords?: readonly ({ pilotId: string } & Partial<IPilot>)[];
        };
        const days =
          (Date.parse(body.envelope.body.currentDate) -
            Date.parse(
              server.record?.body.currentDate ?? body.envelope.body.currentDate,
            )) /
          DAY_MS;
        if (days > 0) server.daysAsked.push(days);
        const verdict = days > 0 ? server.onDaySave?.() : undefined;
        if (typeof verdict === 'object')
          return jsonResponse(403, {
            error: 'The server says no.',
            kind: 'refused',
            code: verdict.refuse,
            reason: 'raw-server-detail',
          });
        const current = server.record?.version ?? 0;
        if (body.baseVersion !== current) {
          // The item route's typed conflict body (pages/api/campaigns/[id].ts).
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
        for (const { pilotId, ...records } of body.pilotRecords ?? []) {
          const pilot = server.pilots.get(pilotId);
          if (pilot) server.pilots.set(pilotId, { ...pilot, ...records });
        }
        if (verdict === 'lose reply') throw new TypeError('network down');
        return jsonResponse(200, server.record);
      }
      server.onCampaignGet?.();
      if (server.getMode === 'fail') {
        throw new TypeError('network down');
      }
      return server.record
        ? jsonResponse(200, server.record)
        : jsonResponse(404, {});
    },
  ) as unknown as typeof fetch;
}

const campaignPuts = (server: IFakeServer): string[] =>
  server.requests.filter((r) => r.startsWith('PUT /api/campaigns/'));
const pilotPuts = (server: IFakeServer): string[] =>
  server.requests.filter((r) => r.startsWith('PUT /api/pilots/'));

// =============================================================================
// controlledHost: the host's socket, and what other players make the host do
// =============================================================================

interface IControlledHost {
  readonly transport: ICampaignSyncTransport;
  readonly sent: ICampaignIntent[];
  /** Called inside each sendHostIntent. */
  onIntent: (sent: ICampaignIntent) => void;
  /**
   * The host commits a guest's AdvanceDay: the record moves its date alone and
   * owes the work (recordAtJournalState), and the event is sent.
   */
  readonly approveGuestDays: (days?: number) => void;
  /** The host commits another change of a guest: the record moves a version. */
  readonly commitGuestChange: (
    change: Partial<SerializedCampaign['body']>,
  ) => void;
}

function controlledHost(server: IFakeServer): IControlledHost {
  const handlers = new Set<(message: IServerMessage) => void>();
  const sent: ICampaignIntent[] = [];
  const commitGuestChange: IControlledHost['commitGuestChange'] = (change) => {
    const record = server.record as SerializedCampaign;
    server.record = {
      ...record,
      version: record.version + 1,
      body: { ...record.body, ...change },
    };
  };
  const host: IControlledHost = {
    sent,
    onIntent: () => undefined,
    commitGuestChange,
    approveGuestDays: (days = 1) => {
      const { campaignId, body } = server.record as SerializedCampaign;
      const start = Date.parse(body.currentDate);
      commitGuestChange({
        currentDate: new Date(start + days * DAY_MS).toISOString(),
        owedDayWork: Array.from({ length: days }, (_, index) =>
          new Date(start + index * DAY_MS).toISOString(),
        ),
      });
      const ts = new Date().toISOString();
      handlers.forEach((handler) =>
        handler({
          kind: 'CampaignEvent',
          matchId: MATCH_ID,
          ts,
          event: {
            sequence: 3,
            campaignId,
            ts,
            authorPlayerId: 'guest-player',
            type: 'CampaignDayAdvanced',
            scope: 'campaign',
            payload: { newDay: days },
          },
        } as IServerMessage),
      );
    },
    transport: {
      matchId: MATCH_ID,
      playerId: 'host-player',
      role: 'host',
      sendProposal: jest.fn(),
      sendDecision: jest.fn(),
      sendParticipation: jest.fn(),
      sendHostIntent: (intent) => {
        sent.push(intent as ICampaignIntent);
        host.onIntent(intent as ICampaignIntent);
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
  return host;
}

// =============================================================================
// The day: processors that write the stores the real ones write
// =============================================================================

const currentPilot = (): ICampaignRosterEntry =>
  useCampaignRosterStore
    .getState()
    .pilots.find((p) => p.pilotId === PILOT_ID) as ICampaignRosterEntry;

const vaultAwards = (): number =>
  (usePilotStore.getState().pilots[0]?.awards ?? []).length;

/** How often the pilot earned each award in the vault. */
const timesEarned = (): (number | undefined)[] =>
  (usePilotStore.getState().pilots[0]?.awards ?? []).map(
    (award) => award.timesEarned,
  );

const refresh = (campaignId: string): Promise<boolean> =>
  useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
    kind: 'committed',
    state: { campaignId },
  });

/** 'never' runs clean; 'once' throws on the next run only; 'always' throws. */
let throwMode: 'never' | 'once' | 'always' = 'never';

const STUB_PROCESSORS: readonly IDayProcessor[] = [
  {
    id: 't6-roster',
    phase: DayPhase.PERSONNEL,
    displayName: 'T6 roster',
    process(campaign) {
      useCampaignRosterStore
        .getState()
        .applyPilotPatches(
          new Map([[PILOT_ID, { xp: currentPilot().xp + 10 }]]),
        );
      return { campaign, events: [] };
    },
  },
  {
    id: 't6-vault',
    phase: DayPhase.PERSONNEL,
    displayName: 'T6 vault',
    process(campaign) {
      usePilotStore.setState((state) => ({
        pilots: state.pilots.map((p) => ({
          ...p,
          awards: [
            ...(p.awards ?? []),
            { awardId: 'award-1', timesEarned: 1, context: {} },
          ],
        })) as typeof state.pilots,
      }));
      return {
        campaign,
        events: [
          {
            type: 'award_granted',
            description: 'award',
            severity: 'info',
            data: { personId: VAULT_ID, awardId: 'award-1' },
          },
        ],
      };
    },
  },
  {
    // Applies every queued outcome, as postBattleProcessor does.
    id: 't6-outcomes',
    phase: DayPhase.MISSIONS - 50,
    displayName: 'T6 outcomes',
    process(campaign) {
      const c = campaign as typeof campaign & {
        pendingBattleOutcomes?: ICombatOutcome[];
        processedBattleIds?: string[];
      };
      const pending = c.pendingBattleOutcomes ?? [];
      if (pending.length === 0) return { campaign, events: [] };
      useCampaignRosterStore.getState().applyPilotPatches(
        new Map([
          [
            PILOT_ID,
            {
              campaignMissions:
                currentPilot().campaignMissions + pending.length,
            },
          ],
        ]),
      );
      const events: IDayEvent[] = pending.map((o) => ({
        type: 'post_battle_applied',
        description: 'applied',
        severity: 'info',
        data: { matchId: o.matchId },
      }));
      return {
        campaign: {
          ...c,
          pendingBattleOutcomes: [],
          processedBattleIds: [
            ...(c.processedBattleIds ?? []),
            ...pending.map((o) => o.matchId),
          ],
        } as typeof campaign,
        events,
      };
    },
  },
  {
    id: 't6-maybe-throws',
    phase: DayPhase.EVENTS,
    displayName: 'T6 maybe throws',
    process(campaign) {
      if (throwMode === 'always') throw new Error('pipeline exploded');
      if (throwMode === 'once') {
        throwMode = 'never';
        throw new Error('pipeline exploded once');
      }
      return { campaign, events: [] };
    },
  },
];

const outcome = (matchId: string): ICombatOutcome =>
  battleWithoutUnits(
    matchId,
    {
      contractId: 'contract-t6',
      scenarioId: null,
      endReason: CombatEndReason.Destruction,
      capturedAt: '3025-06-15T12:00:00Z',
    },
    { reason: 'destruction' },
  );

// =============================================================================
// World
// =============================================================================

function resetWorld(): void {
  uninstallCampaignPersistenceWiring();
  jest.useRealTimers();
  jest.restoreAllMocks();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  _resetCampaignSyncTransportsForTest();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({ pilots: [], error: null });
  resetPilotRequestsForTests();
  clientSafeStorage.removeItem('campaign-store');
  jest.mocked(toast).mockClear();
  throwMode = 'never';
}

const toastMessages = (): string[] =>
  jest
    .mocked(toast)
    .mock.calls.map((call) => (call[0] as { message: string }).message);

/** A refit of the roster's Atlas that takes `estimatedHours`. */
function atlasRefit(estimatedHours: number): IRefitOrder {
  return {
    id: 'refit-1',
    unitId: 'u1',
    targetConfiguration: STANDARD_50_TON_CONFIGURATION,
    targetDesign: {
      unitRef: 'custom-atlas',
      sourceVersion: 1,
      chassis: 'Atlas',
      variant: 'Refit',
      limits: {
        unitId: 'u1',
        maxArmorPerLocation: { left_arm: 30 },
        maxStructurePerLocation: { left_arm: 17 },
        maxAmmoPerBin: {},
      },
    },
    refitClass: RefitClass.VariantUpgrade,
    estimatedCost: 1,
    estimatedHours,
    hoursCompleted: 0,
    status: 'in-progress',
    createdAt: '3025-01-01T00:00:00.000Z',
  };
}

/** Let fire-and-forget requests and their reloads settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** A saved, clean co-op host campaign with one pilot and a controlled host. */
async function buildWorld(pending: readonly ICombatOutcome[] = []) {
  const store = getCampaignStore();
  store.getState().createCampaign('T6 Coop Co.', 'mercenary', undefined, {
    coopSession: createHostCoopSession('ROOM-T6', MATCH_ID),
  });
  const id = store.getState().campaign!.id;
  useCampaignRosterStore.getState().initRoster(id);
  useCampaignRosterStore.getState().addPilot({
    pilotId: PILOT_ID,
    pilotName: 'Ace',
    status: 'Active',
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01T00:00:00.000Z'),
  } as unknown as ICampaignRosterEntry);
  const vault = { id: VAULT_ID, name: 'Ace', awards: [] } as unknown as IPilot;
  usePilotStore.setState({ pilots: [vault] });
  if (pending.length > 0) {
    store.setState({ pendingBattleOutcomes: [...pending] });
  }
  const server: IFakeServer = {
    record: null,
    putMode: 'ok',
    getMode: 'ok',
    requests: [],
    daysAsked: [],
    pilots: new Map([[VAULT_ID, vault]]),
  };
  stubServer(server);
  installCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().markDirty();
  await useCampaignPersistenceStore.getState().saveCampaign();
  registerBuiltinProcessors(campaignDayStores);
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
  STUB_PROCESSORS.forEach(pipeline.register);
  const host = controlledHost(server);
  registerCampaignSyncTransport(host.transport);
  server.requests.length = 0;
  jest.mocked(toast).mockClear();
  const startVersion = server.record!.version;
  const startDate = store.getState().campaign!.currentDate.getTime();
  return { store, server, host, id, startVersion, startDate };
}

const dayMs = (): number =>
  getCampaignStore().getState().campaign?.currentDate.getTime() ?? NaN;
const recordDayMs = (server: IFakeServer): number =>
  Date.parse(server.record!.body.currentDate);

// =============================================================================
// Tests
// =============================================================================

beforeAll(loadStarMap);

/** Drop everything this browser holds in memory; the server's record stays. */
async function reload(id: string): Promise<void> {
  useCampaignPersistenceStore.getState().reset();
  clientSafeStorage.removeItem('campaign-store');
  getCampaignStore().setState({ campaign: null });
  await useCampaignPersistenceStore.getState().loadCampaign(id);
}

type World = Awaited<ReturnType<typeof buildWorld>>;

/** The work of `days` days is done once and saved with their date. */
function expectWorked({ store, server, startDate }: World, days: number): void {
  expect(dayMs()).toBe(startDate + days * DAY_MS);
  expect(recordDayMs(server)).toBe(startDate + days * DAY_MS);
  expect(store.getState().campaign!.owedDayWork ?? []).toEqual([]);
  expect(server.record!.body.owedDayWork ?? []).toEqual([]);
  expect(currentPilot().xp).toBe(10 * days);
  expect(server.record!.body.rosterProjection?.pilots[0].xp).toBe(10 * days);
  expect(vaultAwards()).toBe(days);
}

/** Nothing of a day is left, here or on the server, nor waiting to be saved. */
function expectOldDay({ server, startDate, startVersion }: World): void {
  expect(server.record!.version).toBe(startVersion);
  expect(dayMs()).toBe(startDate);
  expect(currentPilot().xp).toBe(0);
  expect(vaultAwards()).toBe(0);
  expect(pilotPuts(server)).toEqual([]);
  expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
}

describe('a co-op day is computed, then saved whole', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('saves the date and the work in one write, then the awards', async () => {
    const world = await buildWorld();
    const { store, server, host, startVersion } = world;
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(processDay).toHaveBeenCalledTimes(1);
    expect(server.record!.version).toBe(startVersion + 1);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      startVersion + 1,
    );
    expectWorked(world, 1);
    // No command moves the date ahead of the save.
    expect(host.sent).toEqual([]);
    expect(
      server.requests.filter((request) => request.startsWith('PUT')),
    ).toEqual([
      expect.stringMatching(/^PUT \/api\/campaigns\//),
      `PUT /api/pilots/${VAULT_ID}`,
    ]);
  });

  it('sends nothing when a day processor throws, and a retry runs the day once', async () => {
    const world = await buildWorld();
    const { store, server } = world;
    throwMode = 'once';

    expect(await store.getState().advanceDay()).toBeNull();

    expectOldDay(world);
    expect(campaignPuts(server)).toEqual([]);
    expect(toastMessages().join('\n')).toMatch(/not saved.*t6-maybe-throws/i);

    expect(await store.getState().advanceDay()).not.toBeNull();
    expectWorked(world, 1);
  });

  it('takes the day back when a store throws on the way to the save', async () => {
    const world = await buildWorld();
    const { store } = world;
    const save = store.getState().saveCampaign;
    store.setState({
      saveCampaign: () => {
        throw new Error('install tail exploded');
      },
    });

    expect(await store.getState().advanceDay()).toBeNull();
    expect(world.server.record!.version).toBe(world.startVersion);
    expect(dayMs()).toBe(world.startDate);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);

    store.setState({ saveCampaign: save });
    expect(await store.getState().advanceDay()).not.toBeNull();
    expectWorked(world, 1);
  });

  it.each([
    [
      'CAMPAIGN_NOT_CONVERGED',
      /not every player has caught up with the campaign yet\. Nothing was changed\. Try again in a moment\./,
    ],
    ['SYSTEM_CLOSED', /that system is closed to the company/],
    ['MONEY_MISMATCH', /not saved \(The server says no\.\)/],
  ])(
    'takes the day back when the server refuses it with %s, says why, and a retry works',
    async (refuse, words) => {
      const world = await buildWorld();
      const { store, server } = world;
      server.onDaySave = () => ({ refuse });

      expect(await store.getState().advanceDay()).toBeNull();
      await settle();

      expectOldDay(world);
      expect(toastMessages()).toEqual([expect.stringMatching(words)]);
      expect(toastMessages().join()).not.toContain('raw-server-detail');

      server.onDaySave = undefined;
      expect(await store.getState().advanceDay()).not.toBeNull();
      await settle();
      expectWorked(world, 1);
      expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
    },
  );

  it('takes the day back when the server fails, and a retry works', async () => {
    const world = await buildWorld();
    const { store, server } = world;
    server.putMode = 'fail';

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();

    expectOldDay(world);
    expect(toastMessages()).toEqual([
      expect.stringMatching(/day advance was not saved .*try again/),
    ]);

    server.putMode = 'ok';
    expect(await store.getState().advanceDay()).not.toBeNull();
    expectWorked(world, 1);
  });

  it('sends its awards with the save that lands when the page had not read the record', async () => {
    const world = await buildWorld();
    const { store, server, id } = world;
    // The browser's stored copy after a reload whose read failed.
    store.setState({ rehydratedCampaignId: id });
    useCampaignPersistenceStore.setState({ baseVersion: 0 });
    server.getMode = 'fail';
    server.putMode = 'fail';

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();
    expect(server.record!.version).toBe(world.startVersion);
    expect(server.pilots.get(VAULT_ID)?.awards).toEqual([]);

    server.getMode = 'ok';
    server.putMode = 'ok';
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expectWorked(world, 1);
    const saves = (global.fetch as jest.Mock).mock.calls
      .filter(([url]) => String(url).startsWith('/api/campaigns/'))
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => JSON.parse(init.body));
    expect(saves[saves.length - 1].pilotRecords).toEqual([
      expect.objectContaining({
        pilotId: VAULT_ID,
        awards: [expect.objectContaining({ awardId: 'award-1' })],
      }),
    ]);
  });

  it('leaves another campaign alone that was opened while the day was saved', async () => {
    const { store, server, startDate } = await buildWorld();
    const original = store.getState().campaign!;
    server.onDaySave = () => {
      installServerCampaign({
        ...original,
        id: 'campaign-elsewhere',
        coopSession: undefined,
      });
    };

    await store.getState().advanceDay();
    await settle();

    expect(store.getState().campaign!.id).toBe('campaign-elsewhere');
    expect(dayMs()).toBe(startDate);
    // The day that was on its way is saved whole.
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.body.rosterProjection?.pilots[0].xp).toBe(10);
  });

  it('moves a refitted unit only with a day that is saved', async () => {
    const { store, server } = await buildWorld();
    getDayPipeline().register(createRefitProcessor(campaignDayStores));
    const unit = {
      unitId: 'u1',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical' as const,
      unitName: 'Atlas AS7-D',
      chassisVariant: 'AS7-D',
      readiness: 'Ready' as const,
    };
    useCampaignRosterStore.getState().addUnit(unit);
    store.getState().updateCampaign({ refitOrders: [atlasRefit(1)] });
    const units = () => useCampaignRosterStore.getState().units;

    server.onDaySave = () => ({ refuse: 'CAMPAIGN_NOT_CONVERGED' });
    expect(await store.getState().advanceDay()).toBeNull();
    expect(units()).toEqual([unit]);
    expect(store.getState().campaign!.refitOrders?.[0].status).toBe(
      'in-progress',
    );

    server.onDaySave = undefined;
    expect(await store.getState().advanceDay()).not.toBeNull();
    const refitted = {
      unitId: 'u1',
      unitRef: 'custom-atlas',
      unitSource: 'custom',
      sourceVersion: 1,
    };
    expect(units()).toEqual([expect.objectContaining(refitted)]);
    expect(server.record!.body.refitOrders?.[0].status).toBe('completed');
    expect(server.record!.body.rosterProjection?.units).toEqual([
      expect.objectContaining(refitted),
    ]);
  });

  it('saves other changes first, so a refused day does not lose them', async () => {
    const world = await buildWorld();
    const { store, server, startVersion } = world;
    store.setState({
      campaign: { ...store.getState().campaign!, name: 'Edited live' },
    });
    server.onDaySave = () => ({ refuse: 'CAMPAIGN_NOT_CONVERGED' });

    expect(await store.getState().advanceDay()).toBeNull();

    expectOldDay({ ...world, startVersion: startVersion + 1 });
    expect(server.record!.body.name).toBe('Edited live');
    expect(store.getState().campaign!.name).toBe('Edited live');
  });

  it('keeps an edit unsaved that was made while those changes were saved', async () => {
    const { store, server, startDate } = await buildWorld();
    const rename = (name: string) =>
      store.setState({ campaign: { ...store.getState().campaign!, name } });
    rename('Edited live');
    server.onCampaignPut = () => {
      server.onCampaignPut = undefined;
      rename('Edited again');
    };
    server.onDaySave = () => ({ refuse: 'CAMPAIGN_NOT_CONVERGED' });

    expect(await store.getState().advanceDay()).toBeNull();

    expect(dayMs()).toBe(startDate);
    expect(server.record!.body.name).toBe('Edited live');
    expect(store.getState().campaign!.name).toBe('Edited again');
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  /** Every day costs 300 from now on. */
  const bill = () =>
    getDayPipeline().register({
      id: 't6-bill',
      phase: DayPhase.FINANCES,
      displayName: 'T6 bill',
      process: (campaign) => ({ campaign: paid(campaign, 300), events: [] }),
    });
  const paid = (campaign: ICampaign, amount: number): ICampaign => ({
    ...campaign,
    finances: {
      ...campaign.finances,
      balance: new Money(campaign.finances.balance.amount - amount),
    },
  });
  /** One day the server refuses; `during` runs while its answer is under way. */
  async function refuseDay(
    { store, server }: World,
    during: (live: ICampaign) => void | Promise<void>,
    refuse = 'CAMPAIGN_NOT_CONVERGED',
  ): Promise<void> {
    const ask = global.fetch;
    server.onDaySave = () => ({ refuse });
    global.fetch = (async (url: string, init?: RequestInit) => {
      const response = await ask(url, init);
      if (response.status === 403) await during(store.getState().campaign!);
      return response;
    }) as typeof fetch;
    expect(await store.getState().advanceDay()).toBeNull();
    await settle();
    global.fetch = ask;
    server.onDaySave = undefined;
  }
  const TAKEN = 'What you changed meanwhile was taken back too.';

  it.each([
    ['name', 'CAMPAIGN_NOT_CONVERGED', 'Nothing was changed.'],
    ['name', 'MONEY_MISMATCH', 'The campaign was restored; try again.'],
    ['money', 'CAMPAIGN_NOT_CONVERGED', TAKEN],
    ['money', 'SYSTEM_CLOSED', TAKEN],
    ['money', 'MONEY_MISMATCH', TAKEN],
  ])(
    'says what became of an edit of the %s made on a day that cost money and was refused with %s',
    async (edited, code, words) => {
      const world = await buildWorld();
      const { store, startDate } = world;
      const { balance } = store.getState().campaign!.finances;
      bill();

      await refuseDay(
        world,
        (live) =>
          store.setState({
            campaign:
              edited === 'money' ? paid(live, 7) : { ...live, name: 'Edited' },
          }),
        code,
      );

      expect(dayMs()).toBe(startDate);
      expect(currentPilot().xp).toBe(0);
      expect(store.getState().campaign!.finances.balance).toEqual(balance);
      expect(store.getState().campaign!.name).toBe(
        edited === 'money' ? 'T6 Coop Co.' : 'Edited',
      );
      expect(toastMessages()).toEqual([expect.stringContaining(words)]);
      expect(toastMessages()[0].includes(TAKEN)).toBe(words === TAKEN);
    },
  );

  it.each([
    ['is lost', 7],
    ['stays', 0],
  ])(
    'takes forces and missions back with the edits when the money %s',
    async (_how, amount) => {
      const world = await buildWorld();
      const { store, server } = world;
      const mission = createContract({
        id: 'c-1',
        name: 'Garrison',
        employerId: 'davion',
        targetId: 'liao',
      });
      store.getState().missionsStore!.getState().addMission(mission);
      await store.getState().saveCampaign();
      const [[rootId, root]] = store.getState().campaign!.forces;
      bill();

      await refuseDay(world, (live) => {
        const { forcesStore, missionsStore } = store.getState();
        const forces = new Map([[rootId, { ...root, name: 'Edited' }]]);
        const missions = new Map([['c-1', { ...mission, name: 'Edited' }]]);
        forcesStore!.setState({ forces });
        missionsStore!.setState({ missions });
        store.setState({
          campaign: { ...paid(live, amount), forces, missions },
        });
      });
      expect((await store.getState().saveCampaign()).committed).toBe(true);

      const [force, contract] = amount
        ? [root.name, 'Garrison']
        : ['Edited', 'Edited'];
      const { body } = server.record!;
      expect(body.forces.map(([, { name }]) => name)).toEqual([force]);
      expect(body.missions.map(([, { name }]) => name)).toEqual([contract]);
    },
  );

  it('takes a refused day off a pilot who was edited since, once', async () => {
    const world = await buildWorld();
    const { store, server } = world;
    const patch = (change: Partial<ICampaignRosterEntry>) => {
      useCampaignRosterStore
        .getState()
        .applyPilotPatches(new Map([[PILOT_ID, change]]));
      useCampaignPersistenceStore.getState().markDirty();
    };

    await refuseDay(world, () => patch({ pilotName: 'Deuce' }));
    expect(currentPilot()).toMatchObject({ pilotName: 'Deuce', xp: 0 });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    expect(toastMessages()).toEqual([
      expect.stringContaining('Nothing was changed.'),
    ]);
    jest.mocked(toast).mockClear();

    // Experience spent on that day cannot be told from what it gave.
    await refuseDay(world, () => patch({ pilotName: 'Trey', xp: 4 }));
    expect(currentPilot()).toMatchObject({ pilotName: 'Deuce', xp: 0 });
    expect(toastMessages()).toEqual([expect.stringContaining(TAKEN)]);

    expect(await store.getState().advanceDay()).not.toBeNull();
    expect(server.record!.body.rosterProjection?.pilots).toEqual([
      expect.objectContaining({ pilotName: 'Deuce', xp: 10 }),
    ]);
  });

  it('takes a finished refit off a unit that was damaged since', async () => {
    const world = await buildWorld();
    const { store } = world;
    getDayPipeline().register(createRefitProcessor(campaignDayStores));
    const roster = useCampaignRosterStore.getState();
    const unit = {
      unitId: 'u1',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical' as const,
      unitName: 'Atlas AS7-D',
      chassisVariant: 'AS7-D',
      readiness: 'Ready' as const,
    };
    roster.addUnit(unit);
    store.getState().updateCampaign({ refitOrders: [atlasRefit(1)] });
    const damaged = { ...unit, readiness: 'Damaged' as const };

    await refuseDay(world, () => {
      const [refitted] = useCampaignRosterStore.getState().units;
      expect(refitted.unitRef).toBe('custom-atlas');
      useCampaignRosterStore.setState({
        units: [{ ...refitted, readiness: 'Damaged' }],
      });
    });

    expect(useCampaignRosterStore.getState().units).toEqual([damaged]);
  });

  it.each([
    ['read again', false, 0],
    ['read again', true, 0],
    ['opened again', false, 0],
    ['opened again', true, 0],
    ['read again', false, 1],
    ['opened again', true, 1],
  ])(
    'leaves a newer copy alone that was %s before the refusal (edited: %s, days ahead: %s)',
    async (how, isEdited, ahead) => {
      const world = await buildWorld();
      const { store, server, host, startDate } = world;
      const contract = (name: string) =>
        createContract({
          id: 'c-1',
          name,
          employerId: 'davion',
          targetId: 'liao',
        });
      store.getState().missionsStore!.getState().addMission(contract('Old'));
      await store.getState().saveCampaign();
      bill();
      getDayPipeline().register({
        id: 't6-mission',
        phase: DayPhase.MISSIONS,
        displayName: 'T6 mission',
        process: (campaign) => ({
          campaign: {
            ...campaign,
            missions: new Map([['c-1', contract('Of the day')]]),
          },
          events: [],
        }),
      });
      const balance = store.getState().campaign!.finances.balance.amount - 1000;

      await refuseDay(world, async () => {
        const { body } = server.record!;
        host.commitGuestChange({
          currentDate: new Date(startDate + ahead * DAY_MS).toISOString(),
          finances: { ...body.finances, balance },
        });
        if (how === 'opened again') store.setState({ campaign: null });
        await useCampaignPersistenceStore.getState().loadCampaign(world.id);
        if (!isEdited) return;
        const missions = new Map([['c-1', contract('Edited')]]);
        store.getState().missionsStore!.setState({ missions });
        store.setState({
          campaign: { ...store.getState().campaign!, name: 'Edited', missions },
        });
      });

      const expectKept = () => {
        const live = store.getState().campaign!;
        expect(live.finances.balance.amount).toBe(balance);
        expect(live.name).toBe(isEdited ? 'Edited' : 'T6 Coop Co.');
        expect(dayMs()).toBe(startDate + ahead * DAY_MS);
        expect(currentPilot().xp).toBe(0);
        expect(
          store.getState().missionsStore!.getState().getMission('c-1')?.name,
        ).toBe(isEdited ? 'Edited' : 'Old');
      };
      expectKept();
      expect(useCampaignPersistenceStore.getState().dirty).toBe(isEdited);
      expect(toastMessages().join()).not.toContain(TAKEN);

      expect((await store.getState().saveCampaign()).committed).toBe(true);
      expectKept();
      expect(server.record!.body.finances.balance).toBe(balance);
      expect(server.record!.body.name).toBe(
        isEdited ? 'Edited' : 'T6 Coop Co.',
      );
    },
  );

  it.each([
    ['name', true],
    ['money', false],
  ])(
    'keeps an edit of the %s, or says it is lost, when another campaign is opened under a day that cost money (kept: %s)',
    async (edited, isKept) => {
      const world = await buildWorld();
      const { store, id } = world;
      const { name } = store.getState().campaign!;
      const { amount } = store.getState().campaign!.finances.balance;
      bill();
      let left: string | null = null;
      await refuseDay(world, (live) => {
        store.setState({
          campaign:
            edited === 'money' ? paid(live, 7) : { ...live, name: 'Edited' },
        });
        installServerCampaign({ ...live, id: 'elsewhere', name: 'Elsewhere' });
        left = localStorage.getItem(`unsaved-campaign-${id}`);
        expect(toastMessages()).toEqual([]);
      });

      const lost = [
        expect.stringContaining(`What you changed in ${name} while its day`),
      ];
      expect(toastMessages()).toEqual(isKept ? [] : lost);
      const copy = JSON.parse(JSON.parse(left ?? '{}').campaign ?? 'null');
      expect(copy?.state.campaign.name).toBe(isKept ? 'Edited' : undefined);
      expect(copy?.state.campaign.finances.balance).toBe(
        isKept ? amount : undefined,
      );
      expect(store.getState().campaign!.name).toBe('Elsewhere');
    },
  );

  it('does not run the day when those changes cannot be saved', async () => {
    const { store, server, startDate } = await buildWorld();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    store.setState({
      campaign: { ...store.getState().campaign!, name: 'Edited live' },
    });
    server.putMode = 'fail';

    expect(await store.getState().advanceDay()).toBeNull();

    expect(processDay).not.toHaveBeenCalled();
    expect(dayMs()).toBe(startDate);
    expect(toastMessages().join('\n')).toMatch(
      /day was not advanced: the campaign could not be saved first/,
    );
  });

  it('keeps a day refused for want of a sign-in, and saves it with the next Advance', async () => {
    const world = await buildWorld();
    const { store, server } = world;
    server.credentialRefusals = 1;

    // The run stops on the day that was not saved.
    expect(await store.getState().advanceDays(1)).toBeNull();
    await settle();
    expect(dayMs()).toBe(world.startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(world.startDate);

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.daysAsked).toEqual([1, 1]);
    expectWorked(world, 2);
    expect(pilotPuts(server)).toHaveLength(2);
  });
});

/** Advances a day whose save lands with its answer lost and the record unread. */
async function advanceUnanswered(
  store: ReturnType<typeof getCampaignStore>,
  server: IFakeServer,
): Promise<void> {
  server.onDaySave = () => {
    server.getMode = 'fail';
    return 'lose reply';
  };
  expect(await store.getState().advanceDay()).toBeNull();
  await settle();
}

/** Lets the record be read again and answers the saves. */
function serverBack(server: IFakeServer): void {
  server.getMode = 'ok';
  server.onDaySave = undefined;
}

describe('a co-op day whose answer is lost', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('stands when the record shows that it was saved', async () => {
    const world = await buildWorld([outcome('m-1')]);
    const { store, server, startVersion } = world;
    server.onDaySave = () => 'lose reply';

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.record!.version).toBe(startVersion + 1);
    expectWorked(world, 1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(toastMessages()).toEqual([]);

    server.onDaySave = undefined;
    expect(await store.getState().advanceDay()).not.toBeNull();
    expectWorked(world, 2);
  });

  it('is there once, and whole, when the record could not be read until the next Advance', async () => {
    const world = await buildWorld([outcome('m-1')]);
    const { store, server, startDate, startVersion } = world;
    await advanceUnanswered(store, server);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(toastMessages()).toEqual([
      expect.stringMatching(/a day is never applied twice/),
    ]);

    serverBack(server);
    await store.getState().advanceDay();
    await settle();

    expect(server.record!.version).toBe(startVersion + 1);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.body.rosterProjection?.pilots[0].xp).toBe(10);
    expect(currentPilot().xp).toBe(10);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(vaultAwards()).toBe(1);
    expect(server.pilots.get(VAULT_ID)?.awards).toHaveLength(1);
    expect(pilotPuts(server)).toHaveLength(1);

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();
    expect(pilotPuts(server)).toHaveLength(2);
  });

  it('sends its awards once a refresh shows the day, beside those the pilot got since', async () => {
    const { store, server, id } = await buildWorld();
    await advanceUnanswered(store, server);
    expect(vaultAwards()).toBe(0);
    const since = {
      awardId: 'since',
      earnedAt: '',
      context: {},
      timesEarned: 1,
    };
    usePilotStore.setState(({ pilots }) => ({
      pilots: pilots.map((pilot) => ({ ...pilot, awards: [since] })),
    }));

    server.getMode = 'ok';
    await refresh(id);
    await refresh(id);
    await settle();

    expect(
      server.pilots.get(VAULT_ID)?.awards?.map(({ awardId }) => awardId),
    ).toEqual(['award-1', 'since']);
    expect(pilotPuts(server)).toHaveLength(1);
  });

  it('counts its awards once when the next Advance finds it saved and the campaign is opened again', async () => {
    const { store, server, id, startVersion } = await buildWorld([
      outcome('m-1'),
    ]);
    server.onDaySave = () => {
      server.getMode = 'fail';
      return 'lose reply';
    };
    expect(await store.getState().advanceDay()).toBeNull();
    serverBack(server);
    await store.getState().advanceDay();
    await settle();

    store.getState().createCampaign('Other Co.', 'mercenary');
    await useCampaignPersistenceStore.getState().loadCampaign(id);
    await settle();

    expect(store.getState().campaign?.id).toBe(id);
    expect(server.record!.version).toBe(startVersion + 1);
    expect(timesEarned()).toEqual([1]);
    expect(pilotPuts(server)).toHaveLength(1);
  });

  it('has given its awards when the page was closed first', async () => {
    const { store, server, id } = await buildWorld([outcome('m-1')]);
    await advanceUnanswered(store, server);
    serverBack(server);

    dropLostDayAwards(id);
    await reload(id);
    await usePilotStore.getState().loadPilots();

    expect(timesEarned()).toEqual([1]);
    expect(server.pilots.get(VAULT_ID)?.awards).toHaveLength(1);
    expect(pilotPuts(server)).toEqual([]);
  });

  it('shows its awards when something else changed the campaign first', async () => {
    const { store, server, host, id } = await buildWorld([outcome('m-1')]);
    await advanceUnanswered(store, server);
    expect(vaultAwards()).toBe(0);
    serverBack(server);
    host.commitGuestChange({ updatedAt: '3025-06-01T00:00:00.000Z' });

    await refresh(id);
    await settle();

    expect(timesEarned()).toEqual([1]);
    expect(server.pilots.get(VAULT_ID)?.awards).toHaveLength(1);
  });

  it.each([
    ['before', false],
    ['while', true],
  ])(
    'keeps its awards when the pilot was saved for another reason %s the changed campaign was read',
    async (_when, isOut) => {
      const { store, server, host, id } = await buildWorld([outcome('m-1')]);
      await advanceUnanswered(store, server);
      serverBack(server);

      const since = {
        awardId: 'since',
        earnedAt: '',
        context: {},
        timesEarned: 1,
      };
      usePilotStore.setState(({ pilots }) => ({
        pilots: pilots.map((pilot) => ({ ...pilot, awards: [since] })),
      }));
      let answer = (): void => undefined;
      if (isOut)
        server.pilotAnswer = new Promise((resolve) => {
          answer = resolve;
        });
      const saved = usePilotStore.getState().savePilotAwards(VAULT_ID);
      if (!isOut) await saved;
      host.commitGuestChange({ updatedAt: '3025-06-01T00:00:00.000Z' });
      await refresh(id);
      await settle();
      answer();
      await saved;
      await settle();

      const held = [
        usePilotStore.getState().pilots[0],
        server.pilots.get(VAULT_ID),
      ].map((pilot) => pilot?.awards?.map(({ awardId }) => awardId).sort());
      expect(held).toEqual([
        ['award-1', 'since'],
        ['award-1', 'since'],
      ]);
      expect(timesEarned()).toEqual([1, 1]);
    },
  );

  it('keeps its battles when the next Advance runs on top of another change', async () => {
    const { store, server, host, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    const battle = { matchId: 'm-1', campaignId: 'c' };
    usePilotStore.setState(({ pilots }) => ({
      pilots: pilots.map((pilot) => ({ ...pilot, battleRecords: [] })),
    }));
    await advanceUnanswered(store, server);
    // What the day left on the server, and a guest's change of the date back.
    const saved = server.pilots.get(VAULT_ID)!;
    server.pilots.set(VAULT_ID, {
      ...saved,
      battleRecords: [battle],
    } as unknown as IPilot);
    host.commitGuestChange({
      updatedAt: '3025-06-01T00:00:00.000Z',
      currentDate: new Date(startDate).toISOString(),
    });
    serverBack(server);

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.pilots.get(VAULT_ID)?.battleRecords).toEqual([battle]);
    expect(pilotPuts(server)).toHaveLength(1);
  });

  it('gives no awards for a day another change refused', async () => {
    const { store, server, host } = await buildWorld();
    server.onDaySave = () => {
      host.commitGuestChange({ updatedAt: '3025-06-01T00:00:00.000Z' });
      server.getMode = 'fail';
      server.onDaySave = undefined;
      server.putMode = 'fail';
      throw new TypeError('network down');
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();

    expect(vaultAwards()).toBe(0);
    expect(server.pilots.get(VAULT_ID)?.awards).toEqual([]);
  });

  it.each(['first', 'second'])(
    'sends its awards once when only the %s of two unanswered tries arrived',
    async (arrived) => {
      const { store, server, id, startVersion } = await buildWorld([
        outcome('m-1'),
      ]);
      const online = global.fetch;
      const offline = (async () => {
        throw new TypeError('network down');
      }) as unknown as typeof fetch;
      for (const attempt of ['first', 'second']) {
        global.fetch = attempt === arrived ? online : offline;
        await advanceUnanswered(store, server);
      }
      global.fetch = online;
      serverBack(server);
      expect(vaultAwards()).toBe(0);

      await refresh(id);
      await settle();
      store.getState().createCampaign('Other Co.', 'mercenary');
      await useCampaignPersistenceStore.getState().loadCampaign(id);
      await settle();

      expect(server.record!.version).toBe(startVersion + 1);
      expect(currentPilot().xp).toBe(10);
      expect(timesEarned()).toEqual([1]);
      expect(pilotPuts(server)).toHaveLength(1);
    },
  );

  it('is run again when it never arrived', async () => {
    const world = await buildWorld([outcome('m-1')]);
    const { store, server } = world;
    server.onDaySave = () => {
      throw new TypeError('network down');
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();
    expectOldDay(world);
    expect(
      store.getState().pendingBattleOutcomes.map(({ matchId }) => matchId),
    ).toEqual(['m-1']);

    server.onDaySave = undefined;
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();
    expectWorked(world, 1);
    expect(pilotPuts(server)).toHaveLength(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(currentPilot().campaignMissions).toBe(1);
  });
});

describe('a co-op day and another change at the same time', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it("runs again on a guest's change that landed first, without a word", async () => {
    const world = await buildWorld();
    const { store, server, host, startVersion } = world;
    server.onDaySave = () => {
      server.onDaySave = undefined;
      host.commitGuestChange({ name: 'Renamed by guest' });
    };

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.record!.version).toBe(startVersion + 2);
    expect(server.record!.body.name).toBe('Renamed by guest');
    expect(store.getState().campaign!.name).toBe('Renamed by guest');
    expectWorked(world, 1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
    expect(toastMessages()).toEqual([]);
  });

  it('is not applied again when another window saved the same day first', async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-25T10:00:00Z'),
      doNotFake: ['setTimeout', 'clearTimeout'],
    });
    const { store, server, host, startDate, startVersion } = await buildWorld();
    server.onDaySave = () => {
      host.commitGuestChange({
        name: 'Finished elsewhere',
        currentDate: new Date(startDate + DAY_MS).toISOString(),
      });
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();

    expect(server.record!.version).toBe(startVersion + 1);
    expect(store.getState().campaign!.name).toBe('Finished elsewhere');
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(0);
    expect(pilotPuts(server)).toEqual([]);
    expect(toastMessages()).toEqual([
      expect.stringMatching(/already advanced/),
    ]);
  });

  it('does not count a battle again that another window counted with the same day', async () => {
    const { store, server, host, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    server.onDaySave = () => {
      server.onDaySave = undefined;
      host.commitGuestChange({
        currentDate: new Date(startDate + DAY_MS).toISOString(),
        processedBattleIds: ['m-1'],
        pendingBattleOutcomes: [],
      });
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(store.getState().campaign!.processedBattleIds).toEqual(['m-1']);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);

    expect(await store.getState().advanceDay()).not.toBeNull();
    // The record's own roster had no mission: nothing was added to it.
    expect(currentPilot().campaignMissions).toBe(0);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
  });

  it('does not count a battle again when its day landed unanswered and another change followed', async () => {
    const { store, server, host, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    server.onDaySave = () => {
      server.onDaySave = undefined;
      server.onCampaignGet = () => {
        server.onCampaignGet = undefined;
        host.commitGuestChange({
          updatedAt: new Date(Date.now() + 5).toISOString(),
        });
      };
      return 'lose reply';
    };

    await store.getState().advanceDay();
    await settle();
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(toastMessages()).toEqual([
      expect.stringMatching(/already advanced/),
    ]);

    expect(await store.getState().advanceDay()).not.toBeNull();
    expect(currentPilot().campaignMissions).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
  });

  it('counts a battle once that the other change did not count', async () => {
    const { store, server, host } = await buildWorld([outcome('m-1')]);
    server.onDaySave = () => {
      server.onDaySave = undefined;
      host.commitGuestChange({ name: 'Renamed by guest' });
    };

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();
    expect(currentPilot().campaignMissions).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
  });

  it('leaves a battle result that came in meanwhile for the next day', async () => {
    const { store, server, startDate } = await buildWorld([outcome('m-1')]);
    server.onDaySave = () => {
      server.onDaySave = undefined;
      store.getState().enqueueOutcome(outcome('m-late'));
    };

    expect(await store.getState().advanceDay()).not.toBeNull();
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(
      store.getState().pendingBattleOutcomes.map((o) => o.matchId),
    ).toEqual(['m-late']);
    expect(currentPilot().campaignMissions).toBe(1);

    expect(await store.getState().advanceDay()).not.toBeNull();
    expect(store.getState().processedBattleIds).toEqual(['m-1', 'm-late']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(currentPilot().campaignMissions).toBe(2);
  });
});

/**
 * The host route surface's fold of a committed CampaignEvent, as
 * CampaignCoopRouteSurfaceConnected does it: the fold is projected onto the
 * live campaign - for CampaignDayAdvanced, the date moves to the fold's day
 * and the day it left is owed its work (emulated: the hydrated host fold lives
 * in the component) - and refreshSavedRecordAfterCommit re-reads the record.
 */
function mountHostSurfaceFold(host: IControlledHost): void {
  host.transport.onFrame((message) => {
    const event = campaignEventFromMessage(message);
    if (!event) return;
    const store = getCampaignStore();
    const live = store.getState().campaign;
    if (event.type === 'CampaignDayAdvanced' && live?.id === event.campaignId) {
      store.setState({
        campaign: {
          ...live,
          currentDate: new Date(live.currentDate.getTime() + DAY_MS),
          owedDayWork: [live.currentDate.toISOString()],
        },
      });
    }
    refreshSavedRecordAfterCommit(event);
  });
}

/**
 * A day another change refused is computed again once the pilots are read. A
 * refit ordered during that read is in the day, and its own save gets no answer.
 */
describe('a co-op day computed on a refit that is still being checked', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each(['found on the server', 'lost'])('is %s', async (day) => {
    const world = await buildWorld();
    const { store, server, host, startDate } = world;
    server.putMode = 'fail';
    server.getMode = 'fail';
    expect(await store.getState().advanceDay()).toBeNull();
    serverBack(server);
    server.putMode = 'ok';
    host.commitGuestChange({ name: 'Guest' });

    let order: ReturnType<typeof saveTrade> | undefined;
    const answer = jest.mocked(global.fetch).getMockImplementation()!;
    const lostSaves: (() => Promise<Response>)[] = [];
    jest.mocked(global.fetch).mockImplementation(async (url, init) => {
      if (String(url) === '/api/pilots' && !order) {
        order = saveTrade(() => {
          const campaign = store.getState().campaign!;
          store.setState({
            campaign: { ...campaign, refitOrders: [atlasRefit(40)] },
          });
          return { applied: true };
        });
        await settle();
      }
      const envelope = init?.body && JSON.parse(String(init.body)).envelope;
      if (!envelope?.body.refitOrders?.length || lostSaves.length > 1)
        return answer(url, init);
      lostSaves.push(() => answer(url, init));
      if (lostSaves.length === 2 && day !== 'lost') await answer(url, init);
      throw new TypeError('network down');
    });
    const orders = () => store.getState().campaign!.refitOrders ?? [];
    const report = await store.getState().advanceDay();
    await order;
    await settle();

    expect(lostSaves).toHaveLength(2);
    expect(orders()).toHaveLength(1);
    expect(server.record!.body.refitOrders).toHaveLength(1);
    if (day === 'lost') {
      expect(report).toBeNull();
      expect(dayMs()).toBe(startDate);
      expect(currentPilot().xp).toBe(0);
      expect(vaultAwards()).toBe(0);
      expect((await lostSaves[1]!()).status).toBe(409);
      expect(await store.getState().advanceDay()).not.toBeNull();
      await settle();
    } else expect(report).not.toBeNull();
    expectWorked(world, 1);
    expect(server.pilots.get(VAULT_ID)?.awards).toHaveLength(1);
    expect(orders()).toHaveLength(1);
  });
});

describe('a record whose date moved without the work', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('gets the work with the next Advance, which moves no further', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    mountHostSurfaceFold(host);
    host.approveGuestDays();
    await settle();
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(0);
    store.getState().enqueueOutcome(outcome('m-late'));

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.daysAsked).toEqual([]);
    expect(server.record!.version).toBe(startVersion + 2);
    expectWorked(world, 1);
    expect(store.getState().processedBattleIds).toEqual(['m-late']);
    expect(currentPilot().campaignMissions).toBe(1);
  });

  it('gets it after a reload too', async () => {
    const world = await buildWorld();
    const { store, server, host, id } = world;
    host.approveGuestDays();
    await reload(id);

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.daysAsked).toEqual([]);
    expectWorked(world, 1);
  });

  it('gets it when this page only learns of it from its own refused day', async () => {
    const world = await buildWorld();
    const { store, server, host } = world;
    server.onDaySave = () => {
      server.onDaySave = undefined;
      host.approveGuestDays();
    };

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expectWorked(world, 1);
  });

  it('confirms a partial catch-up only for the same remaining days', async () => {
    const { host, store, id } = await buildWorld();
    host.approveGuestDays(3);
    await refresh(id);
    const campaign = store.getState().campaign!;
    const [first, second, third] = campaign.owedDayWork!;
    const sent = { ...campaign, owedDayWork: [second, third] };

    expect(
      matchesSavedDay({ ...campaign, owedDayWork: [second, third] }, sent),
    ).toBe(true);
    expect(
      matchesSavedDay({ ...campaign, owedDayWork: [first, third] }, sent),
    ).toBe(false);
  });

  it.each([
    'conflict',
    'CAMPAIGN_NOT_CONVERGED',
    'SYSTEM_CLOSED',
    'MONEY_MISMATCH',
  ])(
    'never releases a rejected day’s award on refresh after %s',
    async (mode) => {
      jest.useFakeTimers({
        now: new Date('2026-12-25T10:00:00Z'),
        doNotFake: ['setTimeout', 'clearTimeout'],
      });
      const { store, server, host, id, startDate, startVersion } =
        await buildWorld();
      jest.setSystemTime(Date.now() + 10_000);
      // Another window finishes the same date at the same instant, without the award.
      const finishElsewhere = () =>
        host.commitGuestChange({
          name: 'Finished elsewhere',
          currentDate: new Date(startDate + DAY_MS).toISOString(),
          updatedAt: new Date().toISOString(),
        });
      server.onDaySave = () => {
        server.onDaySave = undefined;
        if (mode === 'conflict') finishElsewhere();
        else return { refuse: mode };
      };
      expect(await store.getState().advanceDay()).toBeNull();
      await settle();
      expect(vaultAwards()).toBe(0);
      expect(pilotPuts(server)).toEqual([]);

      if (mode !== 'conflict') finishElsewhere();
      jest.setSystemTime(Date.now() + 60_000);
      await refresh(id);
      await settle();
      expect(store.getState().campaign!.name).toBe('Finished elsewhere');
      expect(server.record!.version).toBe(startVersion + 1);
      expect(currentPilot().xp).toBe(0);
      expect(pilotPuts(server)).toEqual([]);
      expect(vaultAwards()).toBe(0);
      expect(server.pilots.get(VAULT_ID)?.awards).toEqual([]);
    },
  );

  it.each(['conflict', 'later refresh', 'lost reply'])(
    'confirms work before sending awards when two saves share a timestamp (%s)',
    async (mode) => {
      jest.useFakeTimers({
        now: new Date('2026-12-25T10:00:00Z'),
        doNotFake: ['setTimeout', 'clearTimeout'],
      });
      const world = await buildWorld([outcome('m-1')]);
      const { store, server, host, id, startVersion } = world;
      expect(await store.getState().advanceDay()).not.toBeNull();
      await settle();
      expectWorked(world, 1);
      const previous = server.record!.body.updatedAt;

      server.onDaySave = () => {
        server.onDaySave = undefined;
        if (mode === 'lost reply') return 'lose reply';
        host.approveGuestDays();
        if (mode === 'later refresh') {
          server.getMode = 'fail';
          throw new TypeError('network down');
        }
      };
      const report = await store.getState().advanceDay();
      await settle();
      expect(server.record!.body.updatedAt).toBe(previous);
      if (mode === 'later refresh') {
        expect(report).toBeNull();
        jest.setSystemTime(Date.now() + 60_000);
        server.getMode = 'ok';
        await refresh(id);
        await settle();
        expect(store.getState().campaign!.owedDayWork).toHaveLength(1);
        expect(currentPilot().xp).toBe(10);
        expect(vaultAwards()).toBe(1);
        expect(pilotPuts(server)).toHaveLength(1);
        expect(await store.getState().advanceDay()).not.toBeNull();
        await settle();
      } else {
        expect(report).not.toBeNull();
      }

      expectWorked(world, 2);
      expect(server.record!.version).toBe(
        startVersion + (mode === 'lost reply' ? 2 : 3),
      );
      expect(server.pilots.get(VAULT_ID)?.awards).toHaveLength(2);
      expect(pilotPuts(server)).toHaveLength(2);
      expect(store.getState().processedBattleIds).toEqual(['m-1']);
      expect(currentPilot().campaignMissions).toBe(1);
    },
  );

  it('gets it once when a guest change refuses the first try', async () => {
    const world = await buildWorld();
    const { store, server, host } = world;
    mountHostSurfaceFold(host);
    host.approveGuestDays();
    await settle();
    host.commitGuestChange({ name: 'Renamed by guest' });

    expect(await store.getState().advanceDay()).toBeNull();
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(server.record!.body.name).toBe('Renamed by guest');
    expectWorked(world, 1);
  });
});

describe('co-op host journey: one save for the whole trip', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    ['the answer arrives', undefined],
    ['the answer is lost', () => 'lose reply' as const],
  ])('pays, travels and arrives once when %s', async (_name, onDaySave) => {
    const world = await buildWorld([outcome('m-1')]);
    const { store, server, startVersion } = world;
    const before = store.getState().campaign!.finances.balance.amount;
    const preview = store.getState().previewTravelToSystem('outreach')!;
    const { elapsedDays, travelFees } = preview;
    expect(elapsedDays).toBeGreaterThan(1);
    server.onDaySave = onDaySave;

    expect(await store.getState().travelToSystem('outreach')).toBe(true);
    await settle();

    expect(server.daysAsked).toEqual([elapsedDays]);
    expect(server.record!.version).toBe(startVersion + 1);
    expect(server.record!.body.currentSystemId).toBe('outreach');
    expect(server.record!.body.owedJourney).toBeUndefined();
    expectWorked(world, elapsedDays);
    expect(currentPilot().campaignMissions).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    const { finances } = store.getState().campaign!;
    expect(
      finances.transactions.filter(({ id }) => id.startsWith('tx-travel-')),
    ).toHaveLength(1);
    expect(finances.balance.amount).toBeLessThanOrEqual(
      before - travelFees.amount,
    );
  });

  it('leaves the company where it was when the journey is refused', async () => {
    const world = await buildWorld();
    const { store, server } = world;
    const before = store.getState().campaign!;
    server.onDaySave = () => ({ refuse: 'SYSTEM_CLOSED' });

    expect(await store.getState().travelToSystem('outreach')).toBe(false);
    await settle();

    expectOldDay(world);
    const after = store.getState().campaign!;
    expect(after.currentSystemId).toBe(before.currentSystemId);
    expect(after.finances.balance.amount).toBe(before.finances.balance.amount);
    expect(store.getState().activityLog).toEqual([]);
  });
});

describe('co-op host: a week is one save', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    ['the answer arrives', undefined],
    ['the answer is lost', () => 'lose reply' as const],
  ])('saves once and reports every day when %s', async (_name, onDaySave) => {
    const world = await buildWorld();
    world.server.onDaySave = onDaySave;

    const reports = await world.store.getState().advanceDays(7);
    await settle();

    expect(reports?.map(({ date }) => date.getTime())).toEqual(
      Array.from({ length: 7 }, (_, day) => world.startDate + day * DAY_MS),
    );
    expect(world.server.daysAsked).toEqual([7]);
    expectWorked(world, 7);
  });

  it('stops after a step that was not saved', async () => {
    const world = await buildWorld();
    world.server.putMode = 'fail';

    expect(await world.store.getState().advanceDays(7)).toBeNull();
    await settle();

    expectOldDay(world);
    expect(campaignPuts(world.server)).toHaveLength(1);
  });

  it('keeps the days before one that fails, and says so', async () => {
    const world = await buildWorld();
    let runs = 0;
    getDayPipeline().register({
      id: 'day-four',
      phase: DayPhase.EVENTS,
      displayName: 'Day four',
      process(campaign) {
        runs += 1;
        if (runs === 4) throw new Error('day four exploded');
        return { campaign, events: [] };
      },
    });

    expect(await world.store.getState().advanceDays(7)).toHaveLength(3);
    await settle();

    expect(world.server.daysAsked).toEqual([3]);
    expectWorked(world, 3);
    // The failed day's award is gone; the three before it are saved.
    expect(world.server.pilots.get(VAULT_ID)?.awards).toHaveLength(3);
    expect(toastMessages().join()).toMatch(/day four exploded/);
  });

  /** A contract to day `ends` with one open battle, to be fought by `due`. */
  function raid({ startDate }: World, due: number, ends = 60): IContract {
    const day = (offset: number): string =>
      new Date(startDate + offset * DAY_MS).toISOString();
    return {
      ...createContract({
        id: 'raid',
        name: 'Border Raid',
        employerId: 'Davion',
        targetId: 'Kurita',
        status: MissionStatus.ACTIVE,
        startDate: day(0),
        endDate: day(ends),
      }),
      battles: [
        {
          id: 'battle-1',
          forceId: 'force-1',
          role: CombatRole.PATROL,
          enemy: 'Kurita',
          scenarioType: 'standup',
          conditions: {},
          strengthPercent: 100,
          offeredOn: day(0).slice(0, 10),
          dueOn: day(due).slice(0, 10),
        },
      ],
    } as unknown as IContract;
  }

  it('saves the day on which a battle, an offer or a decision comes up before it goes on', async () => {
    const world = await buildWorld();
    const openedOn = '3025-01-06';
    const offeredOn = '3025-01-04';
    let runs = 0;
    getDayPipeline().register({
      id: 'matters',
      phase: DayPhase.EVENTS,
      displayName: 'Matters',
      process(campaign) {
        runs += 1;
        const opened = {
          2: { missions: new Map([['raid', raid(world, 30)]]) },
          4: {
            prisonerRansomOffer: { offeredOn, amount: 1, prisonerIds: ['x'] },
          },
          6: {
            prisonerCustody: {
              ...campaign.prisonerCustody,
              decision: { kind: 'event', openedOn },
            },
          },
        }[runs];
        return { campaign: { ...campaign, ...opened } as never, events: [] };
      },
    });

    expect(await world.store.getState().advanceDays(7)).toHaveLength(7);
    await settle();

    expect(world.server.daysAsked).toEqual([2, 2, 2, 1]);
    expectWorked(world, 7);
  });

  it.each([
    ['is due', 2, 60, 2],
    ['is open when its contract ends', 30, 3, 3],
  ])(
    'stops where a battle a guest brought into the week %s',
    async (_name, due, ends, done) => {
      const world = await buildWorld();
      const { store, server, host } = world;
      const contract = raid(world, due, ends);
      server.onDaySave = () => {
        server.onDaySave = undefined;
        host.commitGuestChange({ missions: [['raid', contract]] } as never);
      };

      expect(await store.getState().advanceDays(7)).toHaveLength(done);
      await settle();

      expect(server.daysAsked).toEqual([7, done]);
      expectWorked(world, done);
      expect(toastMessages().join()).toMatch(/^.*Stopped on .*Border Raid/);
    },
  );

  /** Two bought units, and what the roster held as each day was worked. */
  function watchDeliveries({ startDate }: World) {
    const delivery = (unitId: string, offset: number) => ({
      unitId,
      unitRef: 'atlas-as7-d',
      unitName: unitId,
      chassisVariant: 'AS7-D',
      quality: 'D',
      arrivesOn: new Date(startDate + offset * DAY_MS)
        .toISOString()
        .slice(0, 10),
    });
    const units = new Map<string, number>();
    getDayPipeline().register({
      id: 'roster-size',
      phase: DayPhase.EVENTS,
      displayName: 'Roster size',
      process(campaign, date) {
        units.set(
          date.toISOString(),
          useCampaignRosterStore.getState().units.length,
        );
        return { campaign, events: [] };
      },
    });
    return { units, unitDeliveries: [delivery('a', 3), delivery('b', 5)] };
  }

  it.each([
    ['the answers arrive', undefined],
    ['the answers are lost', () => 'lose reply' as const],
  ])('a bought unit joins on its own day when %s', async (_name, onDaySave) => {
    const world = await buildWorld();
    const { units, unitDeliveries } = watchDeliveries(world);
    world.store.getState().updateCampaign({ unitDeliveries } as never);
    world.server.onDaySave = onDaySave;

    expect(await world.store.getState().advanceDays(7)).toHaveLength(7);
    await settle();

    expect([...units.values()]).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(world.server.daysAsked).toEqual([3, 2, 2]);
    expectWorked(world, 7);
  });

  it('does all owed days with one Advance Day though units join on the way', async () => {
    const world = await buildWorld();
    const { store, server, host, id } = world;
    const { units, unitDeliveries } = watchDeliveries(world);
    host.commitGuestChange({ unitDeliveries } as never);
    host.approveGuestDays(7);
    await reload(id);

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect([...units.values()]).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(server.daysAsked).toEqual([]);
    expectWorked(world, 7);
  });
});

describe('a month in one go is the same campaign as day by day', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  /** 35 days of the real day processors, with a delivery and a refit in them. */
  async function play(coop: boolean, presses: readonly number[]) {
    resetWorld();
    jest.useFakeTimers({
      now: new Date('2026-12-25T10:00:00Z'),
      doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick'],
    });
    let seed = 1;
    jest.spyOn(Math, 'random').mockImplementation(() => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    });
    const { store, server, startDate } = await buildWorld([
      withIdentityManifest(outcome('battle-1')),
    ]);
    const pipeline = getDayPipeline();
    pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
    _resetBuiltinRegistration();
    registerBuiltinProcessors(campaignDayStores);
    if (!coop) {
      _resetCampaignSyncTransportsForTest();
      store.getState().updateCampaign({ coopSession: undefined });
    }
    const day = (offset: number): string =>
      new Date(startDate + offset * DAY_MS).toISOString();
    useCampaignRosterStore.getState().addUnit({
      unitId: 'u1',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      unitName: 'Atlas AS7-D',
      chassisVariant: 'AS7-D',
      readiness: 'Ready',
    });
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(
        new Map([[PILOT_ID, { wounds: 2, recoveryTime: 12 }]]),
      );
    store.getState().updateCampaign({
      missions: new Map([
        [
          'raid',
          createContract({
            id: 'raid',
            name: 'Border Raid',
            employerId: 'Davion',
            targetId: 'Kurita',
            status: MissionStatus.ACTIVE,
            startDate: day(0),
            endDate: day(60),
          }),
        ],
      ]),
      unitDeliveries: [
        {
          unitId: 'bought',
          unitRef: 'locust-lct-1v',
          unitName: 'Locust LCT-1V',
          chassisVariant: 'LCT-1V',
          quality: 'D',
          arrivesOn: day(10).slice(0, 10),
        },
      ],
      refitOrders: [atlasRefit(40)],
    } as never);
    const reports = [];
    for (const days of presses) {
      const done = await store.getState().advanceDays(days);
      await settle();
      reports.push(...(done ?? []));
    }
    if (!coop) await useCampaignPersistenceStore.getState().saveCampaign();
    const result = {
      saved: server.record!.body,
      log: store.getState().activityLog,
      roster: useCampaignRosterStore.getState().units,
      pilots: useCampaignRosterStore.getState().pilots,
      reports,
      toasts: toastMessages(),
    };
    return {
      steps: coop ? server.daysAsked.length : 0,
      // An offer's id ends in dice that the requests in between also throw.
      outcome: JSON.parse(
        JSON.stringify(result).replace(/(contract-\d+)-\w+/g, '$1'),
      ) as typeof result,
    };
  }

  it.each([
    ['co-op', true],
    ['solo', false],
  ])('%s', async (_name, coop) => {
    const daily = await play(
      coop,
      Array.from({ length: 35 }, () => 1),
    );
    const month = await play(coop, [35]);

    expect(daily.outcome.reports[0].campaign).toHaveProperty(
      'dailyBattleAudit',
    );
    // The month did pass a payday, a delivery and a finished refit.
    expect(daily.outcome.reports).toHaveLength(35);
    expect(daily.outcome.saved.finances.transactions.length).toBeGreaterThan(1);
    expect(daily.outcome.roster.map(({ unitId }) => unitId)).toEqual([
      'u1',
      'bought',
    ]);
    expect(daily.outcome.saved.refitOrders?.[0].status).toBe('completed');
    expect(month.outcome).toEqual(daily.outcome);
    expect([daily.steps, month.steps]).toEqual(coop ? [35, 3] : [0, 0]);
  });
});
