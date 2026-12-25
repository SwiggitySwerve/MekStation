/**
 * T6 r3: the co-op host computes the day BEFORE it asks the host to commit it.
 *
 * The host path used to send AdvanceDay first and run the day pipeline only
 * after the host committed D+1 and broadcast it. A pipeline that then threw
 * was rolled back locally to D while the host stayed at D+1 having run no
 * processor. Now the day is computed (pipeline run, nothing saved, nothing
 * installed) first; only a computed day is sent, and only a committed one is
 * installed and saved, at the version the host's commit produced.
 *
 * The day is stubbed with processors that write the stores the built-in ones
 * write (the roster, the pilot vault, the battle ledgers), so the
 * expectations pin how many times each write lands.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';
import type { IPilot } from '@/types/pilot';

import { refreshSavedRecordAfterCommit } from '@/components/campaign/coop/campaignCoopSurfaceHelpers';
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
import { COOP_ADVANCE_TIMEOUT_MS } from '@/stores/campaign/coopDayAdvance';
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
import { RefitClass } from '@/types/campaign/Refit';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('@/components/shared/Toast') as {
  toast: jest.Mock;
};

const MATCH_ID = 'match-t6-coop';
const DAY_MS = 24 * 60 * 60 * 1000;
const PILOT_ID = 'p1';
const VAULT_ID = 'v1';

// =============================================================================
// Stub server: the campaign item route (version compare-and-swap) and the
// pilot routes the vault's award PUT and reload use.
// =============================================================================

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
  /** Every request, in order, as `METHOD url`. */
  readonly requests: string[];
  /** The campaign date each campaign PUT carried, in order. */
  readonly putDates: string[];
  /** The server's pilot rows. */
  readonly pilots: Map<string, IPilot>;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  } as unknown as Response;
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
        server.pilots.set(pilotMatch[1], { ...current, ...updates });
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
        };
        server.putDates.push(body.envelope.body.currentDate);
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
// controlledHost: a host transport that answers only when the test says so
// =============================================================================

interface IControlledHost {
  readonly transport: ICampaignSyncTransport;
  readonly sent: ICampaignIntent[];
  /** Called inside each sendHostIntent, before the host answers. */
  onIntent: (sent: ICampaignIntent) => void;
  /**
   * The host commits the latest AdvanceDay: rewrite the record (the day it
   * moved over is owed its work, as recordAtJournalState writes it), send the
   * event, then acknowledge the intent. An intent id it already committed is
   * replayed from the host's receipt: nothing is rewritten and only the
   * acknowledgement is sent, as the real host does (pinned by
   * coopDayComputeRealHost.test.ts).
   */
  readonly commit: () => void;
  /** As `commit`, but every frame of the reply is lost on the way back. */
  readonly commitWithLostReply: () => void;
  /** Acknowledge an intent (again), as a late or repeated reply does. */
  readonly acknowledge: (intentId: string) => void;
  /**
   * The host commits the latest AdvanceDay on a snapshot-authority campaign:
   * the event is sent and the record is not rewritten.
   */
  readonly commitWithoutRecordRewrite: () => void;
  /** The transport reports an error (a dropped socket). */
  readonly transportError: (message: string) => void;
  /** The host commits a guest proposal: the record moves a version. */
  readonly commitGuestRename: (name: string) => void;
  readonly refuse: (reason: string, code?: string) => void;
}

/** How many days an AdvanceDay asks for, as the real host reads it. */
const daysOf = (intent: ICampaignIntent | undefined): number =>
  intent?.kind === 'AdvanceDay'
    ? ((intent.payload as { readonly days?: number }).days ?? 1)
    : 0;

function controlledHost(server: IFakeServer): IControlledHost {
  const handlers = new Set<(message: IServerMessage) => void>();
  const sent: ICampaignIntent[] = [];
  const committedIntentIds = new Set<string>();
  const errorHandlers = new Set<(error: unknown) => void>();
  const emit = (message: IServerMessage): void =>
    [...handlers].forEach((handler) => handler(message));
  const acknowledge = (intentId: string): void =>
    emit({
      kind: 'IntentAck',
      matchId: MATCH_ID,
      ts: new Date().toISOString(),
      intentId,
    });
  const emitDayAdvanced = (): void => {
    const ts = new Date().toISOString();
    emit({
      kind: 'CampaignEvent',
      matchId: MATCH_ID,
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
  };
  const commitLatest = (rewrite: boolean, reply: boolean): void => {
    const advance = [...sent].reverse().find((i) => i.kind === 'AdvanceDay');
    const intentId = advance?.intentId ?? '';
    const systemId =
      advance?.kind === 'AdvanceDay'
        ? advance.payload.travelToSystemId
        : undefined;
    if (!committedIntentIds.has(intentId)) {
      committedIntentIds.add(intentId);
      const record = server.record as SerializedCampaign;
      if (rewrite) {
        server.record = {
          ...record,
          version: record.version + 1,
          body: {
            ...record.body,
            currentDate: new Date(
              Date.parse(record.body.currentDate) + daysOf(advance) * DAY_MS,
            ).toISOString(),
            owedDayWork: [
              ...(record.body.owedDayWork ?? []),
              ...Array.from({ length: daysOf(advance) }, (_, index) =>
                new Date(
                  Date.parse(record.body.currentDate) + index * DAY_MS,
                ).toISOString(),
              ),
            ],
            ...(systemId === undefined
              ? {}
              : {
                  owedJourney: {
                    systemId,
                    departs: record.body.currentDate,
                    days: daysOf(advance),
                  },
                }),
          },
        };
      }
      if (reply) emitDayAdvanced();
    }
    if (reply) acknowledge(intentId);
  };
  const host: IControlledHost = {
    sent,
    onIntent: () => undefined,
    commit: () => commitLatest(true, true),
    commitWithLostReply: () => commitLatest(true, false),
    acknowledge,
    commitWithoutRecordRewrite: () => commitLatest(false, true),
    transportError: (message) =>
      [...errorHandlers].forEach((handler) => handler(new Error(message))),
    commitGuestRename: (name) => {
      const record = server.record as SerializedCampaign;
      server.record = {
        ...record,
        version: record.version + 1,
        body: { ...record.body, name },
      };
    },
    refuse: (reason, code = 'INVALID_INTENT') => {
      emit({
        kind: 'Error',
        intentId: sent[sent.length - 1].intentId,
        code,
        reason,
      } as unknown as IServerMessage);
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
      onError: (handler) => {
        errorHandlers.add(handler);
        return () => {
          errorHandlers.delete(handler);
        };
      },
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
          awards: [...(p.awards ?? []), { awardId: 'award-1' }],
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

const outcome = (matchId: string): ICombatOutcome => ({
  version: COMBAT_OUTCOME_VERSION,
  matchId,
  contractId: 'contract-t6',
  scenarioId: null,
  endReason: CombatEndReason.Destruction,
  report: {
    version: 1,
    matchId,
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 1,
    units: [],
    mvpUnitId: null,
    log: [],
  },
  unitDeltas: [],
  capturedAt: '3025-06-15T12:00:00Z',
});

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
  toast.mockClear();
  throwMode = 'never';
}

const toastMessages = (): string[] =>
  toast.mock.calls.map((call) => (call[0] as { message: string }).message);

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
    putDates: [],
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
  toast.mockClear();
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

describe('T6 co-op host computes the day before the host commits it', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(C1) a deterministic pipeline throw sends no AdvanceDay: the host stays at D', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    throwMode = 'always';

    const report = await store.getState().advanceDay();

    expect(report).toBeNull();
    expect(host.sent).toEqual([]);
    expect(server.record!.version).toBe(startVersion);
    expect(recordDayMs(server)).toBe(startDate);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(campaignPuts(server)).toEqual([]);
    expect(toastMessages().join('\n')).toMatch(/not saved/i);
    expect(toastMessages().join('\n')).toMatch(/t6-maybe-throws/);
  });

  it('(C2) a transient throw, then a retry that the host commits, patches each pilot once', async () => {
    const { store, server, host, startDate } = await buildWorld();
    throwMode = 'once';

    expect(await store.getState().advanceDay()).toBeNull();
    expect(host.sent).toEqual([]);

    host.onIntent = () => host.commit();
    const report = await store.getState().advanceDay();

    expect(report).not.toBeNull();
    expect(host.sent).toHaveLength(1);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
  });

  it('(C3, cond 7, cond 8) refused after compute: nothing saved, no award PUT, and a committed retry patches once', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    host.onIntent = () => host.refuse('not now');

    const report = await store.getState().advanceDay();
    await settle();

    expect(report).toBeNull();
    expect(host.sent).toHaveLength(1);
    expect(campaignPuts(server)).toEqual([]);
    expect(pilotPuts(server)).toEqual([]);
    expect(server.record!.version).toBe(startVersion);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(toastMessages().join('\n')).toMatch(
      /refused by the host: the host could not apply it\. Nothing was saved\./,
    );

    host.onIntent = () => host.commit();
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
  });

  it('(C4, cond 7, Q2) a timeout after compute, then a retry: works, patches once, applies the queued outcome once', async () => {
    const { store, host, server, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    jest.useFakeTimers();

    const pending = store.getState().advanceDay();
    await jest.advanceTimersByTimeAsync(COOP_ADVANCE_TIMEOUT_MS);
    expect(await pending).toBeNull();
    jest.useRealTimers();

    expect(campaignPuts(server)).toEqual([]);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(currentPilot().campaignMissions).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(
      store.getState().pendingBattleOutcomes.map((o) => o.matchId),
    ).toEqual(['m-1']);
    expect(store.getState().processedBattleIds).toEqual([]);
    expect(toastMessages().join('\n')).toMatch(
      /didn't confirm the day advance, so nothing was changed here\. Try again: a day is never applied twice\./,
    );

    host.onIntent = () => host.commit();
    expect(await store.getState().advanceDay()).not.toBeNull();
    expect(host.sent).toHaveLength(2);
    expect(host.sent[1].intentId).toBe(host.sent[0].intentId);
    expect(currentPilot().xp).toBe(10);
    expect(currentPilot().campaignMissions).toBe(1);
    expect(vaultAwards()).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
  });

  it('(C5) committed: the computed day is saved at the version the host commit produced, and the day is not advanced twice', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    host.onIntent = () => host.commit();

    const report = await store.getState().advanceDay();
    await settle();

    expect(report).not.toBeNull();
    expect(processDay).toHaveBeenCalledTimes(1);
    // The host commit took the record to startVersion + 1; the day's save
    // went on top of it, not over it.
    expect(server.record!.version).toBe(startVersion + 2);
    expect(campaignPuts(server)).toHaveLength(1);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      startVersion + 2,
    );
    // The award PUT went out after the day's save.
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
    expect(
      server.requests.indexOf(`PUT /api/pilots/${VAULT_ID}`),
    ).toBeGreaterThan(
      server.requests.findIndex((r) => r.startsWith('PUT /api/campaigns/')),
    );
  });

  it('(C6, cond 7) a campaign switch while the host answers rolls the computed day back and saves nothing', async () => {
    const { store, server, host } = await buildWorld();
    const original = store.getState().campaign!;
    // The page installs another campaign's server row (no edit, not dirty).
    host.onIntent = () => {
      installServerCampaign({
        ...original,
        id: 'campaign-elsewhere',
        coopSession: undefined,
      });
      host.commit();
    };

    expect(await store.getState().advanceDay()).toBeNull();

    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(campaignPuts(server)).toEqual([]);
    expect(store.getState().campaign!.id).toBe('campaign-elsewhere');
  });

  it('(C7) a refit that finishes on the day moves the unit only once the host commits', async () => {
    const { store, server, host } = await buildWorld();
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
    const limits = {
      unitId: 'u1',
      maxArmorPerLocation: { left_arm: 30 },
      maxStructurePerLocation: { left_arm: 17 },
      maxAmmoPerBin: {},
    };
    store.getState().updateCampaign({
      refitOrders: [
        {
          id: 'refit-1',
          unitId: 'u1',
          targetConfiguration: STANDARD_50_TON_CONFIGURATION,
          targetDesign: {
            unitRef: 'custom-atlas',
            sourceVersion: 1,
            chassis: 'Atlas',
            variant: 'Refit',
            limits,
          },
          refitClass: RefitClass.VariantUpgrade,
          estimatedCost: 1,
          estimatedHours: 1,
          hoursCompleted: 0,
          status: 'in-progress',
          createdAt: '3025-01-01T00:00:00.000Z',
        },
      ],
    });
    const units = () => useCampaignRosterStore.getState().units;

    host.onIntent = () => host.refuse('not now');
    expect(await store.getState().advanceDay()).toBeNull();
    expect(units()).toEqual([unit]);
    expect(store.getState().campaign!.refitOrders?.[0].status).toBe(
      'in-progress',
    );

    host.onIntent = () => host.commit();
    expect(await store.getState().advanceDay()).not.toBeNull();
    const refitted = {
      unitId: 'u1',
      unitRef: 'custom-atlas',
      unitSource: 'custom',
      sourceVersion: 1,
    };
    expect(units()).toEqual([expect.objectContaining(refitted)]);
    // The day's save carries the finished order and the moved unit together.
    expect(server.record!.body.refitOrders?.[0].status).toBe('completed');
    expect(server.record!.body.rosterProjection?.units).toEqual([
      expect.objectContaining(refitted),
    ]);
  });
});

describe('T6 co-op: save first, then compute (Q1)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(P1) a dirty campaign is saved, computed and committed with no recompute, and the day carries the unsaved roster edit', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    // A roster edit and a campaign edit (which makes the campaign dirty).
    useCampaignRosterStore
      .getState()
      .applyPilotPatches(new Map([[PILOT_ID, { xp: 5 }]]));
    store.setState({
      campaign: { ...store.getState().campaign!, name: 'Edited live' },
    });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    const preCompute = useCampaignRosterStore.getState().pilots;
    let recordRosterAtSend: unknown;
    host.onIntent = () => {
      recordRosterAtSend = server.record!.body.rosterProjection?.pilots.map(
        (p) => ({ pilotId: p.pilotId, xp: p.xp }),
      );
      host.commit();
    };

    const report = await store.getState().advanceDay();

    expect(report).not.toBeNull();
    expect(processDay).toHaveBeenCalledTimes(1);
    // The record the host commits on (and the refresh adopts) is the
    // pre-compute roster, so installing the computed roster over it adds
    // only the day.
    expect(recordRosterAtSend).toEqual(
      preCompute.map((p) => ({ pilotId: p.pilotId, xp: p.xp })),
    );
    // Pre-save, host commit, day save.
    expect(server.record!.version).toBe(startVersion + 3);
    expect(server.record!.body.name).toBe('Edited live');
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(15);
    expect(
      server.record!.body.rosterProjection?.pilots.find(
        (p) => p.pilotId === PILOT_ID,
      )?.xp,
    ).toBe(15);
  });

  it('(P2) a failed pre-save refuses the day before compute: no AdvanceDay, nothing changed, its own toast', async () => {
    const { store, server, host, startDate } = await buildWorld();
    const processDay = jest.spyOn(getDayPipeline(), 'processDay');
    store.setState({
      campaign: { ...store.getState().campaign!, name: 'Edited live' },
    });
    server.putMode = 'fail';

    const report = await store.getState().advanceDay();

    expect(report).toBeNull();
    expect(processDay).not.toHaveBeenCalled();
    expect(host.sent).toEqual([]);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    const shown = toastMessages().join('\n');
    expect(shown).toMatch(/could not be saved before asking the host/i);
    expect(shown).not.toMatch(/refused by the host/i);
  });
});

describe('T6 co-op: another command lands with the day', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(S1) a guest proposal committed between compute and commit: the day runs once, on the record that holds the proposal', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    host.onIntent = () => {
      host.commitGuestRename('Renamed by guest');
      host.commit();
    };

    const report = await store.getState().advanceDay();
    await settle();

    expect(report).not.toBeNull();
    expect(campaignPuts(server)).toHaveLength(1);
    expect(server.record!.version).toBe(startVersion + 3);
    expect(server.record!.body.name).toBe('Renamed by guest');
    expect(server.record!.body.owedDayWork).toBeUndefined();
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(store.getState().campaign!.name).toBe('Renamed by guest');
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
  });

  it('(TWO-WINDOWS) another window of the host finished the same day first: it is not applied again', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    host.onIntent = () => {
      host.commit();
      const record = server.record as SerializedCampaign;
      const { owedDayWork: _done, ...body } = record.body;
      server.record = {
        ...record,
        version: record.version + 1,
        body: { ...body, name: 'Finished elsewhere' },
      };
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();

    expect(campaignPuts(server)).toEqual([]);
    expect(pilotPuts(server)).toEqual([]);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(store.getState().campaign!.name).toBe('Finished elsewhere');
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(0);
    expect(toastMessages().join('\n')).toMatch(
      /already advanced in another window/,
    );
  });
});

describe('T6 co-op: outcomes that arrive during the host wait (Q2)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('(Q2a) an outcome enqueued while the host answers stays pending after install and applies once on the next day', async () => {
    const { store, host, startDate } = await buildWorld([outcome('m-1')]);
    // A co-op host's enqueue also sends its own reconcile intent, which this
    // host leaves uncommitted: only the AdvanceDay commit moves the record.
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      store.getState().enqueueOutcome(outcome('m-late'));
      host.commit();
    };

    expect(await store.getState().advanceDay()).not.toBeNull();

    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(
      store.getState().pendingBattleOutcomes.map((o) => o.matchId),
    ).toEqual(['m-late']);
    expect(currentPilot().campaignMissions).toBe(1);

    host.onIntent = (intent) => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };
    expect(await store.getState().advanceDay()).not.toBeNull();

    expect(store.getState().processedBattleIds).toEqual(['m-1', 'm-late']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(currentPilot().campaignMissions).toBe(2);
  });

  it('(Q2b) when the late outcome is itself committed before the day, both outcomes apply once with the day', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') {
        // The host commits the outcome's reconcile intent: the record moves.
        const record = server.record as SerializedCampaign;
        server.record = { ...record, version: record.version + 1 };
        return;
      }
      store.getState().enqueueOutcome(outcome('m-late'));
      host.commit();
    };

    expect(await store.getState().advanceDay()).not.toBeNull();

    expect(dayMs()).toBe(startDate + DAY_MS);
    expect([...store.getState().processedBattleIds].sort()).toEqual([
      'm-1',
      'm-late',
    ]);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(currentPilot().campaignMissions).toBe(2);
    expect(currentPilot().xp).toBe(10);
    expect(server.record!.version).toBe(startVersion + 3);
  });
});

describe('T6 co-op: a retry after the host committed late (r4)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  /** Only AdvanceDay is committed; an outcome's reconcile intent is left pending. */
  const commitAdvanceOnly =
    (host: IControlledHost) =>
    (intent: ICampaignIntent): void => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };

  async function expectDayCompletedOnce(
    world: Awaited<ReturnType<typeof buildWorld>>,
  ): Promise<void> {
    const { store, server, startDate } = world;
    await settle();
    // Saved at D+1 with the day's work, on top of the host's late commit.
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(world.startVersion + 2);
    expect(
      server.record!.body.rosterProjection?.pilots.find(
        (p) => p.pilotId === PILOT_ID,
      )?.xp,
    ).toBe(10);
    // Processors ran once for the day: one pilot patch, one award, one PUT.
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
    // The outcome queued while dirty was applied exactly once, not dropped.
    expect(store.getState().processedBattleIds).toEqual(['m-late']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
    expect(currentPilot().campaignMissions).toBe(1);
    expect(server.record!.body.owedDayWork).toBeUndefined();
    expect(useCampaignPersistenceStore.getState().saveState).not.toBe(
      'conflict',
    );
  }

  it('(L1) timeout, the host commits late, an outcome makes the campaign dirty, retry: the day completes once', async () => {
    const world = await buildWorld();
    const { store, host } = world;
    jest.useFakeTimers();
    const first = store.getState().advanceDay();
    await jest.advanceTimersByTimeAsync(COOP_ADVANCE_TIMEOUT_MS);
    expect(await first).toBeNull();
    jest.useRealTimers();

    // The host commits the timed-out intent after all; nobody is listening.
    host.commit();
    host.onIntent = commitAdvanceOnly(host);
    store.getState().enqueueOutcome(outcome('m-late'));
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    toast.mockClear();

    const report = await store.getState().advanceDay();

    expect(report).not.toBeNull();
    expect(host.sent.filter((i) => i.kind === 'AdvanceDay')).toHaveLength(1);
    await expectDayCompletedOnce(world);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
  });

  it('(L2) the host commits, the player switches away and back, an outcome makes the campaign dirty, retry: the day completes once', async () => {
    const world = await buildWorld();
    const { store, host } = world;
    const original = store.getState().campaign!;
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      installServerCampaign({
        ...original,
        id: 'campaign-elsewhere',
        coopSession: undefined,
      });
      host.commit();
    };
    expect(await store.getState().advanceDay()).toBeNull();

    installServerCampaign(original);
    host.onIntent = commitAdvanceOnly(host);
    store.getState().enqueueOutcome(outcome('m-late'));
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    toast.mockClear();

    const report = await store.getState().advanceDay();

    expect(report).not.toBeNull();
    expect(host.sent.filter((i) => i.kind === 'AdvanceDay')).toHaveLength(1);
    await expectDayCompletedOnce(world);
  });

  it('(LOST-REPLY) the host commits but its reply is lost: the same press finishes the day once', async () => {
    const { store, server, host, startDate, startVersion } = await buildWorld();
    host.onIntent = () => host.commitWithLostReply();
    jest.useFakeTimers();
    const pending = store.getState().advanceDay();
    await jest.advanceTimersByTimeAsync(COOP_ADVANCE_TIMEOUT_MS);
    const report = await pending;
    jest.useRealTimers();
    await settle();

    expect(report).not.toBeNull();
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
  });

  it('(REPEATED-REPLY) a repeated reply to day D is not taken as the answer for D+1', async () => {
    const { store, server, host, startDate } = await buildWorld();
    host.onIntent = () => host.commit();
    expect(await store.getState().advanceDay()).not.toBeNull();
    const first = host.sent[0].intentId;

    host.onIntent = () => {
      host.acknowledge(first);
      host.refuse('not now');
    };
    expect(await store.getState().advanceDay()).toBeNull();

    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
  });

  it('(GUEST-DAY) a day the host approved for a guest gets its work on the next Advance, which moves no further', async () => {
    const { store, server, host, startDate } = await buildWorld();
    mountHostSurfaceFold(host);
    // The approval commits an AdvanceDay this window never sent.
    host.sent.push({
      kind: 'AdvanceDay',
      campaignId: store.getState().campaign!.id,
      intentId: 'guest-proposal-day',
      payload: { days: 1 },
    } as ICampaignIntent);
    host.commit();
    await settle();
    expect(currentPilot().xp).toBe(0);
    host.sent.length = 0;

    expect(await store.getState().advanceDay()).not.toBeNull();

    expect(host.sent).toEqual([]);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
  });
});

describe('T6 co-op: re-review findings (r5)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  const commitAdvanceOnly =
    (host: IControlledHost) =>
    (intent: ICampaignIntent): void => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };

  it('(F1a) snapshot-authority: the host commits and the day save fails: the roster and vault writes are taken back', async () => {
    const { store, server, host } = await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      // The row does not move on a snapshot-authority commit.
      host.commitWithoutRecordRewrite();
      server.putMode = 'fail';
    };

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(pilotPuts(server)).toEqual([]);
    expect(toastMessages().join('\n')).toMatch(
      /not saved here .*but the host has advanced the day\. Advance the day again to finish it\./,
    );
  });

  it('(F4) a transport error is unconfirmed, not a refusal: nothing is saved, and the toast says it is safe to try again', async () => {
    const { store, server, host, startDate } = await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind === 'AdvanceDay') host.transportError('socket closed');
    };

    expect(await store.getState().advanceDay()).toBeNull();

    expect(campaignPuts(server)).toEqual([]);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    const shown = toastMessages().join('\n');
    expect(shown).toMatch(/didn't confirm the day advance/);
    expect(shown).not.toMatch(/refused by the host/);
  });

  it('(F1b, F2) journal-native: the refresh after the commit fails, nothing is saved, and a dirty retry finishes day D once', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      host.commit();
      server.getMode = 'fail';
    };

    expect(await store.getState().advanceDay()).toBeNull();
    expect(campaignPuts(server)).toEqual([]);
    expect(dayMs()).toBe(startDate);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(server.record!.version).toBe(startVersion + 1);
    expect(toastMessages().join('\n')).toMatch(
      /The host advanced the day, but the campaign could not be re-read here\. Advance the day again to finish it\./,
    );

    // The retry is dirty: its pre-save is refused by the row the host moved,
    // which brings back the record that owes day D.
    server.getMode = 'ok';
    host.onIntent = commitAdvanceOnly(host);
    store.getState().enqueueOutcome(outcome('m-late'));
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    toast.mockClear();

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-late']);
    expect(useCampaignPersistenceStore.getState().saveState).not.toBe(
      'conflict',
    );
  });

  it('(F4) a transport error after a late commit: the record says the day is owed, and that press finishes it once', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    jest.useFakeTimers();
    const first = store.getState().advanceDay();
    await jest.advanceTimersByTimeAsync(COOP_ADVANCE_TIMEOUT_MS);
    expect(await first).toBeNull();
    jest.useRealTimers();
    host.commit();

    // The next retry hits a dropped socket.
    host.onIntent = (intent) => {
      if (intent.kind === 'AdvanceDay') host.transportError('socket closed');
    };
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
  });

  it('(F3) after a reload, the day the host advanced is finished from the record', async () => {
    const { store, server, host, id, startDate, startVersion } =
      await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      host.commit();
      server.putMode = 'fail';
    };
    expect(await store.getState().advanceDay()).toBeNull();

    // The reload: nothing in memory survives, only the server's record.
    useCampaignPersistenceStore.getState().reset();
    clientSafeStorage.removeItem('campaign-store');
    store.setState({ campaign: null });
    server.putMode = 'ok';
    await useCampaignPersistenceStore.getState().loadCampaign(id);
    expect(dayMs()).toBe(startDate + DAY_MS);
    host.sent.length = 0;

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(host.sent).toEqual([]);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(server.record!.body.owedDayWork).toBeUndefined();
    expect(currentPilot().xp).toBe(10);
  });
});

/**
 * The host route surface's fold of a committed CampaignEvent, as
 * CampaignCoopRouteSurfaceConnected does it (:198-231): the fold is projected
 * onto the live campaign - for CampaignDayAdvanced, the date moves to the
 * fold's day and the day it left is owed its work (emulated: the hydrated
 * host fold lives in the component) - and
 * refreshSavedRecordAfterCommit, the production helper, re-reads the record.
 */
function mountHostSurfaceFold(host: IControlledHost): () => void {
  return host.transport.onFrame((message) => {
    const event = campaignEventFromMessage(message);
    if (!event) return;
    if (event.type === 'CampaignDayAdvanced') {
      const store = getCampaignStore();
      const live = store.getState().campaign;
      if (live?.id === event.campaignId) {
        store.setState({
          campaign: {
            ...live,
            currentDate: new Date(live.currentDate.getTime() + DAY_MS),
            owedDayWork: [live.currentDate.toISOString()],
          },
        });
      }
    }
    refreshSavedRecordAfterCommit(event);
  });
}

describe('T6 co-op: a day the host committed is finished from the record (r6)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  const commitAdvanceOnly =
    (host: IControlledHost) =>
    (intent: ICampaignIntent): void => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };
  const advanceIds = (host: IControlledHost): string[] =>
    host.sent.filter((i) => i.kind === 'AdvanceDay').map((i) => i.intentId);

  /** Timeout, then the host commits late and the mounted surface folds it. */
  async function lateCommitFoldedBySurface(
    world: Awaited<ReturnType<typeof buildWorld>>,
  ): Promise<void> {
    const { store, host, startDate } = world;
    mountHostSurfaceFold(host);
    jest.useFakeTimers();
    const first = store.getState().advanceDay();
    await jest.advanceTimersByTimeAsync(COOP_ADVANCE_TIMEOUT_MS);
    expect(await first).toBeNull();
    jest.useRealTimers();
    host.commit();
    await settle();
    // The surface took the commit in: the live campaign is the host's D+1,
    // with no processor run.
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(0);
  }

  it('(C8F1-500) the host commits, the day save fails 500, a retry finishes D: day D runs once and D+1 is saved with it', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      host.commit();
      server.putMode = 'fail';
    };
    expect(await store.getState().advanceDay()).toBeNull();
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);

    server.putMode = 'ok';
    host.onIntent = commitAdvanceOnly(host);
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(advanceIds(host)).toHaveLength(1);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
  });

  it('(C8F1-409) a guest command lands between the refresh and the save, the save is refused 409, a retry finishes D on the guest\u2019s record', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      host.commit();
      server.onCampaignPut = () => {
        server.onCampaignPut = undefined;
        host.commitGuestRename('Renamed by guest');
      };
    };
    expect(await store.getState().advanceDay()).toBeNull();
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);

    host.onIntent = commitAdvanceOnly(host);
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(advanceIds(host)).toHaveLength(1);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 3);
    expect(server.record!.body.name).toBe('Renamed by guest');
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(pilotPuts(server)).toEqual([`PUT /api/pilots/${VAULT_ID}`]);
  });

  it('(S1-PIN) with the host surface mounted, a late commit it takes in is finished by the next Advance', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    await lateCommitFoldedBySurface(world);
    host.onIntent = commitAdvanceOnly(host);
    store.getState().enqueueOutcome(outcome('m-late'));

    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(advanceIds(host)).toHaveLength(1);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-late']);
    expect(currentPilot().campaignMissions).toBe(1);
  });

  it('(GUEST+1) a guest command this window has not read refuses the finishing save; the next Advance finishes the day once', async () => {
    const world = await buildWorld();
    const { store, server, host, startDate, startVersion } = world;
    await lateCommitFoldedBySurface(world);
    host.commitGuestRename('Renamed by guest');

    expect(await store.getState().advanceDay()).toBeNull();
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(server.record!.version).toBe(startVersion + 3);
    expect(server.record!.body.name).toBe('Renamed by guest');
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);
  });
});

describe('T6 co-op: advanceDays and the post-commit install tail (B-3, r8/r9)', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    [
      'CAMPAIGN_NOT_CONVERGED',
      'participants-behind guest-player:0; requiredRevision 1',
      /not every player has caught up with the campaign yet\. Nothing was changed\. Try again in a moment\./,
    ],
    [
      'CAMPAIGN_STALE_HEAD',
      'stale-head',
      /the campaign changed on the host\. Nothing was saved\. Reload the campaign before trying again\./,
    ],
    [
      'AUTH_REJECTED',
      'campaign-host-intent-requires-host',
      /the host didn't accept this request from this session\. Nothing was saved\. Reload or rejoin the campaign, and make sure you are the campaign's host\./,
    ],
    [
      'SOMETHING_NEW',
      'raw-server-detail',
      /the host could not apply it\. Nothing was saved\./,
    ],
  ])(
    '(REFUSAL-WORDS) a %s refusal is shown in plain words, never the raw server reason',
    async (code, reason, words) => {
      const { store, host } = await buildWorld();
      host.onIntent = (intent) => {
        if (intent.kind === 'AdvanceDay') host.refuse(reason, code);
      };

      expect(await store.getState().advanceDay()).toBeNull();

      const shown = toastMessages().join(' | ');
      expect(shown).toMatch(words);
      expect(shown).not.toContain(reason);
      expect(shown).not.toContain(code);
    },
  );

  it('(NULL-AFTER-REFRESH) the campaign closed once the committed record is read: nothing is installed or saved', async () => {
    const { store, server, host } = await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };
    // The player closes the campaign just as the refresh finishes.
    const persistence = useCampaignPersistenceStore.getState();
    const refresh = persistence.refreshAfterCommittedCommand;
    jest
      .spyOn(persistence, 'refreshAfterCommittedCommand')
      .mockImplementation(async (...args) => {
        const adopted = await refresh(...args);
        store.setState({ campaign: null });
        return adopted;
      });

    expect(await store.getState().advanceDay()).toBeNull();
    await settle();

    expect(store.getState().campaign).toBeNull();
    expect(campaignPuts(server)).toEqual([]);
    expect(pilotPuts(server)).toEqual([]);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
  });

  it('(B-3) a day save refused for want of a credential stands; the next Advance starts after it without applying a day twice', async () => {
    const { store, server, host, startDate } = await buildWorld();
    const days: string[] = [];
    const processDay = getDayPipeline().processDay;
    jest
      .spyOn(getDayPipeline(), 'processDay')
      .mockImplementation((campaign) => {
        days.push(campaign.currentDate.toISOString());
        return processDay(campaign);
      });
    // The host commits each intent once; a resent (already committed) intent
    // is refused at once, so a recompute of day D fails this test on its own
    // assertions instead of waiting out the host deadline.
    const committed = new Set<string>();
    const replayed: string[] = [];
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      if (committed.has(intent.intentId)) {
        replayed.push(intent.intentId);
        host.refuse('replayed');
        return;
      }
      committed.add(intent.intentId);
      host.commit();
    };
    // The first day's save is refused for want of a credential; the
    // persistence layer keeps it pending and the day stands here.
    server.credentialRefusals = 1;

    const reports = await store.getState().advanceDays(1);
    await settle();

    const d = new Date(startDate).toISOString();
    const next = new Date(startDate + DAY_MS).toISOString();
    // The run stops on the day that was not committed.
    expect(reports).toBeNull();
    expect(days).toEqual([d]);
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
    expect(vaultAwards()).toBe(1);

    // The next Advance saves the pending day first and starts D+1.
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(days).toEqual([d, next]);
    expect(replayed).toEqual([]);
    expect(
      host.sent.filter((i) => i.kind === 'AdvanceDay').map((i) => i.intentId),
    ).toEqual([expect.stringContaining(d), expect.stringContaining(next)]);
    expect(dayMs()).toBe(startDate + 2 * DAY_MS);
    expect(currentPilot().xp).toBe(20);
    expect(vaultAwards()).toBe(2);
    expect(pilotPuts(server)).toHaveLength(2);
  });

  it('(ADVDAYS-STOP) advanceDays(3) stops after days the host committed but this client could not save: no further AdvanceDay', async () => {
    const { store, server, host, startDate } = await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind !== 'AdvanceDay') return;
      host.commit();
      // Every day save after the commit fails.
      server.putMode = 'fail';
    };

    const reports = await store.getState().advanceDays(3);
    await settle();

    expect(reports).toBeNull();
    expect(host.sent.filter((i) => i.kind === 'AdvanceDay')).toHaveLength(1);
    expect(recordDayMs(server)).toBe(startDate + 3 * DAY_MS);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);
    expect(toastMessages().join('\n')).toMatch(
      /but the host has advanced the day\. Advance the day again to finish it\./,
    );
  });

  it('(XTHROW) a throw in the install tail after the commit leaves the host record live: the next Advance never saves day D over D+1', async () => {
    const { store, server, host, startDate } = await buildWorld();
    host.onIntent = (intent) => {
      if (intent.kind === 'AdvanceDay') host.commit();
    };
    // The day's own save throws synchronously, after the day was installed.
    const save = store.getState().saveCampaign;
    let throwOnce = true;
    store.setState({
      saveCampaign: () => {
        if (throwOnce) {
          throwOnce = false;
          throw new Error('install tail exploded');
        }
        return save();
      },
    });

    expect(await store.getState().advanceDay()).toBeNull();
    // The live campaign is the host's D+1 record, not the pre-commit D.
    expect(dayMs()).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(0);
    expect(vaultAwards()).toBe(0);

    const putsBefore = server.putDates.length;
    expect(await store.getState().advanceDay()).not.toBeNull();
    await settle();

    // The press finished day D's work on D+1 and moved no further. No save
    // carried day D after the host's commit.
    expect(
      server.putDates
        .slice(putsBefore)
        .filter((date) => Date.parse(date) === startDate),
    ).toEqual([]);
    expect(recordDayMs(server)).toBe(startDate + DAY_MS);
    expect(currentPilot().xp).toBe(10);
  });
});

describe('co-op host journey: one command for the whole trip', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('computes every travel day, asks the host once, and saves once', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld([
      outcome('m-1'),
    ]);
    const { elapsedDays } = store.getState().previewTravelToSystem('outreach')!;
    expect(elapsedDays).toBeGreaterThan(1);
    host.onIntent = () => host.commit();

    expect(await store.getState().travelToSystem('outreach')).toBe(true);
    await settle();

    expect(host.sent).toEqual([
      expect.objectContaining({
        kind: 'AdvanceDay',
        payload: { days: elapsedDays, travelToSystemId: 'outreach' },
      }),
    ]);
    expect(campaignPuts(server)).toHaveLength(1);
    expect(server.record!.version).toBe(startVersion + 2);
    expect(recordDayMs(server)).toBe(startDate + elapsedDays * DAY_MS);
    expect(server.record!.body.currentSystemId).toBe('outreach');
    expect(dayMs()).toBe(startDate + elapsedDays * DAY_MS);
    expect(currentPilot().xp).toBe(10 * elapsedDays);
    expect(currentPilot().campaignMissions).toBe(1);
    expect(store.getState().processedBattleIds).toEqual(['m-1']);
    expect(store.getState().pendingBattleOutcomes).toEqual([]);
  });

  it.each([
    ['the same press', false],
    ['the next Advance, after an unread record', true],
  ])(
    'finishes a journey whose reply was lost once, on %s',
    async (_when, readFails) => {
      const { store, server, host, startDate } = await buildWorld();
      const before = store.getState().campaign!.finances.balance.amount;
      const preview = store.getState().previewTravelToSystem('outreach')!;
      const { elapsedDays, travelFees } = preview;
      host.onIntent = () => {
        if (!readFails || host.sent.length > 1) host.commitWithLostReply();
        host.transportError('socket dropped');
      };

      const travelled = await store.getState().travelToSystem('outreach');
      if (readFails) {
        // The host commits after this press gave up; the next Advance names
        // the same date, so the host refuses it as another command.
        host.commitWithLostReply();
        host.onIntent = () => host.refuse('intent-identity-conflict');
        await store.getState().advanceDay();
      } else {
        expect(travelled).toBe(true);
      }
      await settle();

      const { body } = server.record!;
      expect(recordDayMs(server)).toBe(startDate + elapsedDays * DAY_MS);
      expect(body.currentSystemId).toBe('outreach');
      expect(body.owedDayWork).toBeUndefined();
      expect(body.owedJourney).toBeUndefined();
      expect(currentPilot().xp).toBe(10 * elapsedDays);
      expect(
        store
          .getState()
          .campaign!.finances.transactions.filter((transaction) =>
            transaction.id.startsWith('tx-travel-'),
          ),
      ).toHaveLength(1);
      expect(
        store.getState().campaign!.finances.balance.amount,
      ).toBeLessThanOrEqual(before - travelFees.amount);
    },
  );

  it('leaves the company where it was when the host refuses the journey', async () => {
    const { store, server, host, startVersion, startDate } = await buildWorld();
    const before = store.getState().campaign!;
    host.onIntent = () => host.refuse('not now');

    expect(await store.getState().travelToSystem('outreach')).toBe(false);
    await settle();

    expect(campaignPuts(server)).toEqual([]);
    expect(server.record!.version).toBe(startVersion);
    expect(dayMs()).toBe(startDate);
    expect(store.getState().campaign!.currentSystemId).toBe(
      before.currentSystemId,
    );
    expect(store.getState().campaign!.finances.balance.amount).toBe(
      before.finances.balance.amount,
    );
    expect(currentPilot().xp).toBe(0);
    expect(store.getState().activityLog).toEqual([]);
  });
});

describe('co-op host: a week is one command', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  type World = Awaited<ReturnType<typeof buildWorld>>;
  const daysSent = ({ host }: World): number[] => host.sent.map(daysOf);
  const daysPassed = ({ store, startDate }: World): number =>
    (store.getState().campaign!.currentDate.getTime() - startDate) / DAY_MS;
  const owed = ({ store }: World): number =>
    store.getState().campaign!.owedDayWork?.length ?? 0;
  /** The day's work of `days` days is done and saved, and none is owed. */
  function expectWorked(world: World, days: number): void {
    expect(daysPassed(world)).toBe(days);
    expect(owed(world)).toBe(0);
    expect(currentPilot().xp).toBe(10 * days);
    expect(vaultAwards()).toBe(days);
    expect(recordDayMs(world.server)).toBe(world.startDate + days * DAY_MS);
    expect(world.server.record!.body.owedDayWork ?? []).toEqual([]);
    expect(world.server.record!.body.rosterProjection?.pilots[0].xp).toBe(
      10 * days,
    );
  }

  it('asks the host once, saves once and reports every day', async () => {
    const world = await buildWorld();
    world.host.onIntent = () => world.host.commit();

    const reports = await world.store.getState().advanceDays(7);
    await settle();

    expect(reports?.map(({ date }) => date.getTime())).toEqual(
      Array.from({ length: 7 }, (_, day) => world.startDate + day * DAY_MS),
    );
    expect(daysSent(world)).toEqual([7]);
    expect(campaignPuts(world.server)).toHaveLength(1);
    expectWorked(world, 7);
  });

  it('does all of its work in the same press when the reply is lost', async () => {
    const world = await buildWorld();
    world.host.onIntent = () => {
      world.host.commitWithLostReply();
      world.host.transportError('socket gone');
    };

    const reports = await world.store.getState().advanceDays(7);
    await settle();

    expect(reports).toHaveLength(7);
    expect(daysSent(world)).toEqual([7]);
    expectWorked(world, 7);
    expect(toastMessages().join()).toMatch(/already advanced 7 days/);
  });

  it("keeps a guest's change that landed in between, and does all of its work on it", async () => {
    const world = await buildWorld();
    world.host.onIntent = () => {
      world.host.commitGuestRename('Renamed');
      world.host.commit();
    };

    expect(await world.store.getState().advanceDays(7)).toHaveLength(7);
    await settle();

    expect(world.store.getState().campaign!.name).toBe('Renamed');
    expectWorked(world, 7);
  });

  it('finishes all of it with the next press after a failed save', async () => {
    const world = await buildWorld();
    world.host.onIntent = () => {
      world.host.commit();
      world.server.putMode = 'fail';
    };
    expect(await world.store.getState().advanceDays(7)).toBeNull();
    await settle();
    expect(owed(world)).toBe(7);
    expect(currentPilot().xp).toBe(0);
    world.server.putMode = 'ok';

    expect(await world.store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect(daysSent(world)).toEqual([7]);
    expectWorked(world, 7);
  });

  it('keeps the days before one that fails, and says so', async () => {
    const world = await buildWorld();
    world.host.onIntent = () => world.host.commit();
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

    expect(daysSent(world)).toEqual([3]);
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
    world.host.onIntent = () => world.host.commit();
    const { openedOn, offeredOn } = {
      openedOn: '3025-01-06',
      offeredOn: '3025-01-04',
    };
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

    expect(daysSent(world)).toEqual([2, 2, 2, 1]);
    expectWorked(world, 7);
  });

  it.each([
    ['is due', 2, 60, 2],
    ['is open when its contract ends', 30, 3, 3],
  ])(
    'leaves the rest owed when a battle a guest brought into them %s',
    async (_name, due, ends, done) => {
      const world = await buildWorld();
      const contract = raid(world, due, ends);
      world.host.onIntent = () => {
        world.host.commitGuestRename('Renamed');
        const record = world.server.record!;
        world.server.record = {
          ...record,
          body: { ...record.body, missions: [['raid', contract]] },
        };
        world.host.commit();
      };

      expect(await world.store.getState().advanceDays(7)).toHaveLength(done);
      await settle();

      expect(owed(world)).toBe(7 - done);
      expect(currentPilot().xp).toBe(10 * done);
      expect(toastMessages().join()).toMatch(/^.*Stopped on .*Border Raid/);
    },
  );

  const answers: readonly [string, (host: IControlledHost) => void][] = [
    ['the host answers', (host) => host.commit()],
    [
      'the reply is lost',
      (host) => {
        host.commitWithLostReply();
        host.transportError('socket gone');
      },
    ],
  ];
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

  it.each(answers)(
    'a bought unit joins on its own day when %s',
    async (_name, answer) => {
      const world = await buildWorld();
      const { units, unitDeliveries } = watchDeliveries(world);
      world.store.getState().updateCampaign({ unitDeliveries } as never);
      world.host.onIntent = () => answer(world.host);

      expect(await world.store.getState().advanceDays(7)).toHaveLength(7);
      await settle();

      expect([...units.values()]).toEqual([0, 0, 0, 1, 1, 2, 2]);
      expect(daysSent(world)).toEqual([3, 2, 2]);
      expectWorked(world, 7);
    },
  );

  it.each(answers)(
    'does all owed days in one press though units join on the way, when %s',
    async (_name, answer) => {
      const world = await buildWorld();
      const { units, unitDeliveries } = watchDeliveries(world);
      world.host.onIntent = () => {
        // Bought by a guest just before the host moved its clock.
        world.host.commitGuestRename('Renamed');
        const record = world.server.record!;
        world.server.record = {
          ...record,
          body: { ...record.body, unitDeliveries },
        } as SerializedCampaign;
        answer(world.host);
      };

      expect(await world.store.getState().advanceDays(7)).toHaveLength(7);
      await settle();

      expect([...units.values()]).toEqual([0, 0, 0, 1, 1, 2, 2]);
      expect(daysSent(world)).toEqual([7]);
      expectWorked(world, 7);
    },
  );

  it('does all owed days with one Advance Day though a unit joins on the way', async () => {
    const world = await buildWorld();
    const { units, unitDeliveries } = watchDeliveries(world);
    world.host.onIntent = () => {
      world.host.commitGuestRename('Renamed');
      const record = world.server.record!;
      world.server.record = {
        ...record,
        body: { ...record.body, unitDeliveries },
      } as SerializedCampaign;
      world.host.commit();
      world.server.putMode = 'fail';
    };
    expect(await world.store.getState().advanceDays(7)).toBeNull();
    await settle();
    expect(owed(world)).toBe(7);
    world.server.putMode = 'ok';
    units.clear();

    expect(await world.store.getState().advanceDay()).not.toBeNull();
    await settle();

    expect([...units.values()]).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(daysSent(world)).toEqual([7]);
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
    const { store, server, host, startDate } = await buildWorld([
      withIdentityManifest(outcome('battle-1')),
    ]);
    const pipeline = getDayPipeline();
    pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
    _resetBuiltinRegistration();
    registerBuiltinProcessors(campaignDayStores);
    host.onIntent = () => host.commit();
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
      refitOrders: [
        {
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
          estimatedHours: 40,
          hoursCompleted: 0,
          status: 'in-progress',
          createdAt: '3025-01-01T00:00:00.000Z',
        },
      ],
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
      steps: host.sent.length,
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
