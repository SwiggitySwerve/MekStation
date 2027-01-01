/**
 * The co-op host adopts the saved record's new version after it folds a
 * committed co-op update, so its next save is not refused as stale. The real
 * stores run; the faked row answers a GET with its record and a PUT with the
 * item route's compare-and-swap, and a commit rewrites the row and sends a frame.
 */

import { act, cleanup, render } from '@testing-library/react';

import type {
  CampaignSyncFrameHandler,
  ICampaignSyncTransport,
  IConnectStoredCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { describeSaveState } from '@/components/campaign/campaignSaveStatus';
import { toast } from '@/components/shared/Toast';
import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import {
  _resetCampaignSyncTransportsForTest,
  connectStoredCampaignSyncTransport,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  _resetDayPipeline,
  DayPhase,
  getDayPipeline,
} from '@/lib/campaign/dayPipeline';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { emptyCombatOutcome } from '@/stores/campaign/__tests__/emptyCombatOutcome.test-helpers';
import {
  commitDay,
  type IAppliedDay,
} from '@/stores/campaign/campaignDayCommit';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import {
  captureDayAdvanceSnapshot,
  recordStoredCampaign,
} from '@/stores/campaign/dayAdvanceSnapshot';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';

// Only the connect factory is faked, as in the host-projection suite: the
// frame decoders the surface folds through stay real.
jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return { ...actual, connectStoredCampaignSyncTransport: jest.fn() };
});

// The host effect opens a real runtime session; these rows are about the
// frame-to-record path, so the session is stubbed.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => {
  const actual = jest.requireActual('@/lib/campaign/coop/coopRuntimeSession');
  return {
    ...actual,
    openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
    subscribeCoopPendingProposals: jest.fn(() => () => undefined),
  };
});

// The refused-save toast is the user-visible half of the rollback.
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));

const connectMock = connectStoredCampaignSyncTransport as unknown as jest.Mock<
  ICampaignSyncTransport | null,
  [IConnectStoredCampaignSyncOptions]
>;
const toastMock = toast as unknown as jest.Mock;

const MATCH_ID = 'match-host-record';
const ROOM_CODE = 'ABC234';
const CAMPAIGN_ID = 'campaign-host-record';
const OTHER_CAMPAIGN_ID = 'campaign-someone-else';
const INSTANCE_ID = 'instance-host-record';
const START_BALANCE = 1_000_000;
const SPENT_BALANCE = 950_000;
const LOADED_VERSION = 4;
const START_DATE = '3025-01-01T00:00:00.000Z';
const NEXT_DAY = '3025-01-02T00:00:00.000Z';

// --- Socket seam ---

/** Emits frames into every handler the surface registered on the fake transport. */
type EmitFrame = (message: IServerMessage) => void;

/**
 * Installs a transport whose frames the test drives by hand and returns the
 * function that delivers a frame to the surface's registered handlers.
 */
function installTransport(role: 'host' | 'guest'): EmitFrame {
  const handlers = new Set<CampaignSyncFrameHandler>();
  const transport: ICampaignSyncTransport = {
    campaignId: CAMPAIGN_ID,
    matchId: MATCH_ID,
    playerId: role === 'host' ? 'host-player' : 'guest-player',
    role,
    sendProposal: jest.fn(),
    sendDecision: jest.fn(),
    sendHostIntent: jest.fn(),
    sendParticipation: jest.fn(),
    onFrame: (handler) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    onError: () => () => undefined,
    close: jest.fn(),
    lastSeq: () => -1,
  };
  connectMock.mockImplementation(() => transport);
  return (message) => {
    handlers.forEach((handler) => handler(message));
  };
}

/**
 * The hydration baseline a (re)connecting surface receives first: a
 * CampaignSnapshotPublished stamped sequence -1 on the CampaignSnapshot
 * kind, as the server's wire mapping sends every snapshot.
 */
function baselineFrame(
  revision = 0,
  savedThrough?: number,
  balance = START_BALANCE,
  day = 0,
  rowFollowsLog?: boolean,
): IServerMessage {
  return {
    kind: 'CampaignSnapshot',
    matchId: MATCH_ID,
    ts: START_DATE,
    event: {
      sequence: -1,
      campaignId: CAMPAIGN_ID,
      ts: START_DATE,
      authorPlayerId: 'host-player',
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: {
        matchId: MATCH_ID,
        revision,
        ...(savedThrough === undefined ? {} : { savedThrough }),
        ...(rowFollowsLog === undefined ? {} : { rowFollowsLog }),
        state: {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance,
          day,
        },
      },
    },
  } as IServerMessage;
}

/**
 * The checkpoint a live host publishes when it adopts a host save
 * (adoptSavedCheckpoint): a full-state snapshot on the CampaignSnapshot
 * kind, at the revision the save appended.
 */
function checkpointFrame(
  revision: number,
  balance?: number,
  day?: number,
): IServerMessage {
  const frame = baselineFrame(revision, undefined, balance, day);
  if (frame.kind !== 'CampaignSnapshot') throw new Error('not a snapshot');
  return { ...frame, event: { ...frame.event, sequence: revision } };
}

/** A committed FundsChanged for `campaignId`, the frame an approved co-op spend broadcasts. */
function fundsChangedFrame(
  sequence: number,
  balance: number,
  campaignId: string = CAMPAIGN_ID,
): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: START_DATE,
    event: {
      sequence,
      campaignId,
      ts: START_DATE,
      authorPlayerId: 'host-player',
      type: 'FundsChanged',
      scope: 'campaign',
      payload: { delta: balance - START_BALANCE, reason: 'Ammo', balance },
    },
  } as IServerMessage;
}

/** A committed CampaignDayAdvanced, the frame the host's AdvanceDay intent broadcasts. */
function dayAdvancedFrame(sequence: number, newDay: number): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: START_DATE,
    event: {
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: START_DATE,
      authorPlayerId: 'host-player',
      type: 'CampaignDayAdvanced',
      scope: 'campaign',
      payload: { previousDay: newDay - 1, newDay },
    },
  } as IServerMessage;
}

// --- Network seam: one campaigns row ---

interface ICapturedRequest {
  readonly method: string;
  readonly url: string;
  readonly baseVersion?: number;
  readonly envelope?: SerializedCampaign;
  readonly foldSequence?: number;
  readonly status: number;
}

interface IFakeCampaignsRow {
  /** The stored record, advanced by accepted PUTs and by `commitCoopCommand`. */
  record: SerializedCampaign;
  readonly requests: ICapturedRequest[];
}

/** A JSON round trip, which is what the record goes through on the network. */
function overTheWire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The host's campaign as its page first held it: a co-op host at day 0. */
function hostCampaign(): ICampaign {
  return {
    ...createCampaign('GM Campaign', 'mercenary', {
      startingFunds: START_BALANCE,
    }),
    id: CAMPAIGN_ID,
    campaignStartDate: new Date(START_DATE),
    currentDate: new Date(START_DATE),
    coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
  };
}

/**
 * Installs fetch as a campaigns row holding `initial`. A GET of the item
 * route answers the stored record; a PUT answers the item route's
 * compare-and-swap: a stale baseVersion is refused 409 with the typed body
 * and the stored record as `current`, a current one is stored at the next
 * version and answered 200. Every request is recorded with its status.
 */
function installCampaignsRow(initial: SerializedCampaign): IFakeCampaignsRow {
  const row: IFakeCampaignsRow = { record: initial, requests: [] };
  const itemUrl = `/api/campaigns/${encodeURIComponent(CAMPAIGN_ID)}`;
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = String(init?.method ?? 'GET').toUpperCase();
      if (url !== itemUrl) {
        row.requests.push({ method, url, status: 404 });
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: 'not found' }),
        } as Response);
      }
      if (method === 'GET') {
        row.requests.push({ method, url, status: 200 });
        const body = overTheWire(row.record);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => body,
        } as Response);
      }
      const put = JSON.parse(String(init?.body)) as {
        readonly envelope: SerializedCampaign;
        readonly baseVersion: number;
        readonly foldSequence?: number;
      };
      if (put.baseVersion !== row.record.version) {
        row.requests.push({
          method,
          url,
          baseVersion: put.baseVersion,
          envelope: put.envelope,
          status: 409,
        });
        const current = overTheWire(row.record);
        return Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({
            kind: 'conflict',
            reason: 'base-state-unavailable',
            recoveryAction: 'resync-to-active-head',
            conflictingFields: [],
            currentVersion: current.version,
            current,
          }),
        } as Response);
      }
      row.record = {
        ...put.envelope,
        version: row.record.version + 1,
        instanceId: INSTANCE_ID,
        authority: sourceCampaignAuthority(),
      };
      row.requests.push({
        method,
        url,
        baseVersion: put.baseVersion,
        envelope: put.envelope,
        foldSequence: put.foldSequence,
        status: 200,
      });
      const saved = overTheWire(row.record);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => saved,
      } as Response);
    });
  return row;
}

/** The record the row holds before any co-op command: the host campaign at LOADED_VERSION. */
function loadedRecord(campaign: ICampaign): SerializedCampaign {
  return overTheWire(
    buildSerializedCampaign(
      campaign,
      'device-host',
      LOADED_VERSION,
      undefined,
      {
        instanceId: INSTANCE_ID,
        authority: sourceCampaignAuthority(),
      },
    ),
  );
}

/**
 * U35e's rewrite of a journal-native campaign's row after a committed
 * command: the stored record at version + 1 with the journal's balance and,
 * when given, its date (campaignRecordJournalState.ts). Nothing else moves.
 */
function commitCoopCommand(
  row: IFakeCampaignsRow,
  journal: { readonly balance: number; readonly currentDate?: string },
): void {
  row.record = {
    ...row.record,
    version: row.record.version + 1,
    body: {
      ...row.record.body,
      currentDate: journal.currentDate ?? row.record.body.currentDate,
      finances: { ...row.record.body.finances, balance: journal.balance },
    },
  };
}

// --- Driving helpers ---

/** Runs pending microtasks and one macrotask inside act, so a queued read settles. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) {
      await Promise.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Delivers one frame to the mounted surface and lets whatever it started settle. */
async function deliver(
  emit: EmitFrame,
  message: IServerMessage,
): Promise<void> {
  await act(async () => {
    emit(message);
  });
  await settle();
}

/**
 * Seeds the browser the way the page shell does: the live campaign in the
 * campaign store, then the persistence store's load of the row, which
 * stamps campaignId, baseVersion and the cache key.
 */
async function loadAs(campaign: ICampaign): Promise<void> {
  useCampaignStore().getState().switchCampaign(campaign);
  await act(async () => {
    await useCampaignPersistenceStore.getState().loadCampaign(CAMPAIGN_ID);
  });
  await settle();
}

/** Mounts the connected surface over whatever campaign the campaign store now holds. */
function mountSurface(): void {
  const campaign = useCampaignStore().getState().campaign;
  render(
    <CampaignCoopRouteSurfaceConnected
      campaign={campaign}
      routeId="dashboard"
    />,
  );
}

/** The host's next save through the campaign store, the co-op save path. */
async function hostSaves(): Promise<{ readonly committed: boolean }> {
  let result: { readonly committed: boolean } = { committed: false };
  await act(async () => {
    result = await useCampaignStore().getState().saveCampaign();
  });
  await settle();
  return result;
}

/** A host edit through updateCampaign, which a co-op campaign saves at once. */
async function hostEdits(updates: Partial<ICampaign>): Promise<void> {
  await act(async () => {
    await useCampaignStore().getState().updateCampaign(updates);
  });
  await settle();
}

/** The requests with `method` recorded after the first `from` requests. */
function requestsSince(
  row: IFakeCampaignsRow,
  from: number,
  method: string,
): ICapturedRequest[] {
  return row.requests
    .slice(from)
    .filter((request) => request.method === method);
}

/** The live campaign's balance as a number. */
function liveBalance(): number | undefined {
  return useCampaignStore().getState().campaign?.finances.balance.amount;
}

/** The message of every toast the persistence store raised, in order. */
function toastMessages(): string[] {
  return toastMock.mock.calls.map(
    ([config]) => (config as { readonly message: string }).message,
  );
}

/**
 * Holds every `method` response (PUT unless named) until `release` is called. The row is still
 * written when the request is made, which models a write the server has
 * committed whose response has not reached the browser yet.
 */
function holdPutResponses(method = 'PUT'): { readonly release: () => void } {
  const spy = globalThis.fetch as unknown as jest.Mock;
  const inner = spy.getMockImplementation() as (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
  const held: Array<() => void> = [];
  spy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const answer = inner(input, init);
    if (String(init?.method ?? 'GET').toUpperCase() !== method) return answer;
    return new Promise<Response>((resolve) => {
      held.push(() => resolve(answer));
    });
  });
  return {
    release: () => {
      spy.mockImplementation(inner);
      held.splice(0).forEach((resolve) => resolve());
    },
  };
}

/**
 * Starts a host rename through updateCampaign (which a co-op campaign saves
 * at once) and, once the PUT is on the wire, hands back the pending edit
 * inside an object (an async function returning the promise itself would
 * wait for it).
 */
async function hostStartsRename(
  name: string,
): Promise<{ readonly done: Promise<unknown> }> {
  let done: Promise<unknown> = Promise.resolve();
  await act(async () => {
    done = Promise.resolve(
      useCampaignStore().getState().updateCampaign({ name }),
    );
  });
  await settle();
  return { done };
}

/**
 * A host campaign loaded from its row and mounted on a fake transport, with the
 * server's baseline frame delivered unless `baseline` is off.
 */
async function mountLoadedHost({ baseline = true } = {}) {
  // The row and the page hold the same campaign, root force id included.
  const campaign = hostCampaign();
  const row = installCampaignsRow(loadedRecord(campaign));
  await loadAs(campaign);
  const emit = installTransport('host');
  mountSurface();
  await settle();
  if (baseline) await deliver(emit, baselineFrame());
  return { row, emit };
}

beforeEach(() => {
  // A browser copy left by the case before would make this load a reload of it.
  window.localStorage.clear();
  // This browser hosts the session, as one that started it does.
  rememberHostedCoopMatch(MATCH_ID, 'host-player');
});

describe('CampaignCoopRouteSurfaceConnected - the host adopts the saved record after a co-op commit', () => {
  beforeEach(() => {
    connectMock.mockReset();
    toastMock.mockReset();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignPersistenceStore.getState().reset();
    window.sessionStorage.clear();
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: 'host-player',
      wireToken: 'wire-token',
      displayName: 'GM',
    });
    installCampaignPersistenceWiring();
  });

  afterEach(() => {
    cleanup();
    uninstallCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    jest.restoreAllMocks();
  });

  it('(h1) a journal-native host folds an approved co-op spend and its next save carries it at the rewritten version', async () => {
    const { row, emit } = await mountLoadedHost();
    const beforeCommit = row.requests.length;

    // The GM approved a guest's spend: the server committed it and, the
    // campaign being journal-native, rewrote the row at the next version.
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
    const readsAfterCommit = requestsSince(row, beforeCommit, 'GET').length;
    const baseVersionAfterFold =
      useCampaignPersistenceStore.getState().baseVersion;

    const result = await hostSaves();

    // One object, so a failure shows every consequence of the save at once.
    expect({
      readsAfterCommit,
      baseVersionAfterFold,
      puts: requestsSince(row, beforeCommit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
        balance: put.envelope?.body.finances.balance,
      })),
      committed: result.committed,
      saveState: useCampaignPersistenceStore.getState().saveState,
      rowVersion: row.record.version,
      rowBalance: row.record.body.finances.balance,
      liveBalance: liveBalance(),
      toasts: toastMessages(),
    }).toEqual({
      readsAfterCommit: 1,
      baseVersionAfterFold: LOADED_VERSION + 1,
      puts: [
        {
          status: 200,
          baseVersion: LOADED_VERSION + 1,
          balance: SPENT_BALANCE,
        },
      ],
      committed: true,
      saveState: 'saved',
      rowVersion: LOADED_VERSION + 2,
      rowBalance: SPENT_BALANCE,
      liveBalance: SPENT_BALANCE,
      toasts: [],
    });
  });

  it("(h2) after the host's own day advance commits, its next edit is saved at the rewritten version, not refused and reverted", async () => {
    const { row, emit } = await mountLoadedHost();

    // The day advance saves first (useCampaignStore.dayActions.ts), then
    // sends its AdvanceDay intent; that commit rewrites the row again.
    await hostEdits({ currentDate: new Date(NEXT_DAY) });
    const rowVersionAfterDaySave = row.record.version;
    const beforeCommit = row.requests.length;
    commitCoopCommand(row, { balance: START_BALANCE, currentDate: NEXT_DAY });
    await deliver(emit, dayAdvancedFrame(1, 1));
    const readsAfterCommit = requestsSince(row, beforeCommit, 'GET').length;
    const baseVersionAfterFold =
      useCampaignPersistenceStore.getState().baseVersion;

    await hostEdits({ name: 'Renamed Command' });

    expect({
      rowVersionAfterDaySave,
      readsAfterCommit,
      baseVersionAfterFold,
      puts: requestsSince(row, beforeCommit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
        name: put.envelope?.body.name,
        currentDate: put.envelope?.body.currentDate,
      })),
      liveName: useCampaignStore().getState().campaign?.name,
      saveState: useCampaignPersistenceStore.getState().saveState,
      rowName: row.record.body.name,
      toasts: toastMessages(),
    }).toEqual({
      rowVersionAfterDaySave: LOADED_VERSION + 1,
      readsAfterCommit: 1,
      baseVersionAfterFold: LOADED_VERSION + 2,
      puts: [
        {
          status: 200,
          baseVersion: LOADED_VERSION + 2,
          name: 'Renamed Command',
          currentDate: NEXT_DAY,
        },
      ],
      liveName: 'Renamed Command',
      saveState: 'saved',
      rowName: 'Renamed Command',
      toasts: [],
    });
  });

  it("(g) a guest's fold of a committed frame does not read the record", async () => {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs({
      ...hostCampaign(),
      coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
    });
    expect(useCampaignStore().getState().campaign?.coopSession?.mode).toBe(
      'guest',
    );
    const emit = installTransport('guest');
    mountSurface();
    await settle();
    const beforeFrames = row.requests.length;

    await deliver(emit, baselineFrame());
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));

    // The guest folded it (its mirror moved) but read nothing.
    expect(useCampaignMirrorStore.getState().campaign?.balance).toBe(
      SPENT_BALANCE,
    );
    expect(row.requests.slice(beforeFrames)).toHaveLength(0);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      LOADED_VERSION,
    );
  });

  it('(o) a committed frame for another campaign does not read the record', async () => {
    const { row, emit } = await mountLoadedHost();
    const beforeFrame = row.requests.length;

    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE, OTHER_CAMPAIGN_ID));

    expect(row.requests.slice(beforeFrame)).toHaveLength(0);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      LOADED_VERSION,
    );
  });

  const saveSnapshot = () => {
    const state = useCampaignPersistenceStore.getState();
    return { dirty: state.dirty, label: describeSaveState(state).label };
  };

  describe('2.3.45: server state the host folds is not an unsaved edit', () => {
    /** A host edit on the store, as a page control makes it, not yet saved. */
    function hostEditsUnsaved(updates: Partial<ICampaign>): void {
      const store = useCampaignStore();
      const campaign = store.getState().campaign;
      if (!campaign) throw new Error('no campaign loaded');
      act(() => {
        store.setState({ campaign: { ...campaign, ...updates } });
      });
    }

    it("(n2) the checkpoint echoing the host's own save leaves it clean", async () => {
      const { row, emit } = await mountLoadedHost();
      await hostEdits({ name: 'Renamed Command' });
      expect(row.record.body.name).toBe('Renamed Command');
      const afterSave = saveSnapshot();

      await deliver(emit, checkpointFrame(1));

      expect(afterSave).toEqual({ dirty: false, label: 'Saved' });
      expect(saveSnapshot()).toEqual(afterSave);
    });

    it.each([
      ['with a shared log', 'in time'],
      ['with a shared log', 'after its frames'],
      ['from before shared logs', 'in time'],
      ['from before shared logs', 'after its frames'],
    ])(
      "(n8) the host's own day, in a campaign %s, stays saved when the answer comes %s",
      async (kind, answer) => {
        const { row, emit } = await mountLoadedHost();
        const held = holdPutResponses();
        let saving: Promise<unknown> = Promise.resolve();
        await act(async () => {
          const { campaign, updateCampaign } = useCampaignStore().getState();
          saving = Promise.resolve(
            updateCampaign({
              currentDate: new Date(NEXT_DAY),
              finances: {
                ...campaign!.finances,
                balance: new Money(SPENT_BALANCE),
              },
            }),
          );
        });
        await settle();
        const answered = async () => {
          held.release();
          await act(async () => void (await saving));
          await settle();
        };
        if (answer === 'in time') await answered();
        // One save, so one checkpoint and its day, as the server sends them.
        if (kind === 'with a shared log')
          await deliver(emit, checkpointFrame(1, SPENT_BALANCE, 1));
        await deliver(emit, dayAdvancedFrame(2, 1));
        if (answer !== 'in time') await answered();

        expect(row.record.body.currentDate).toBe(NEXT_DAY);
        expect({ ...saveSnapshot(), balance: liveBalance() }).toEqual({
          dirty: false,
          label: 'Saved',
          balance: SPENT_BALANCE,
        });
      },
    );

    it('(n9) an event that changes nothing of the campaign leaves it saved', async () => {
      installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
      await deliver(emit, baselineFrame());

      const { event, ...frame } = dayAdvancedFrame(1, 1) as Extract<
        IServerMessage,
        { kind: 'CampaignEvent' }
      >;
      await deliver(emit, {
        ...frame,
        event: {
          ...event,
          type: 'BattleResultRecorded',
          payload: {
            battleId: 'b',
            result: 'victory',
            contractPay: 0,
            pilots: [],
          },
        },
      } as IServerMessage);

      expect(saveSnapshot()).toEqual({ dirty: false, label: 'Saved' });
    });

    it('(n3) an edit made just before the fold stays unsaved and is saved', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });
      const beforeEdit = row.requests.length;

      hostEditsUnsaved({ name: 'Edited Before Fold' });
      await deliver(emit, baselineFrame());
      const afterFold = saveSnapshot();
      const result = await hostSaves();

      expect({
        afterFold,
        liveName: useCampaignStore().getState().campaign?.name,
        committed: result.committed,
        puts: requestsSince(row, beforeEdit, 'PUT').map((put) => ({
          status: put.status,
          name: put.envelope?.body.name,
          balance: put.envelope?.body.finances.balance,
        })),
      }).toEqual({
        afterFold: { dirty: true, label: 'Unsaved Changes' },
        liveName: 'Edited Before Fold',
        committed: true,
        puts: [
          { status: 200, name: 'Edited Before Fold', balance: START_BALANCE },
        ],
      });
    });

    it.each(['after', 'before'] as const)(
      '(n4) an edit a store subscriber (%s the dirty bridge) makes during the fold stays unsaved and is saved',
      async (order) => {
        const row = installCampaignsRow(loadedRecord(hostCampaign()));
        await loadAs(hostCampaign());
        const emit = installTransport('host');
        const store = useCampaignStore();
        let armed = false;
        const subscribeEditor = () =>
          store.subscribe((state, previous) => {
            if (!armed || !state.campaign) return;
            if (state.campaign === previous.campaign) return;
            armed = false;
            store.setState({
              campaign: { ...state.campaign, name: 'Edited During Fold' },
            });
          });
        let unsubscribeEditor: () => void;
        if (order === 'before') {
          uninstallCampaignPersistenceWiring();
          unsubscribeEditor = subscribeEditor();
          installCampaignPersistenceWiring();
        } else {
          unsubscribeEditor = subscribeEditor();
        }
        mountSurface();
        await settle();
        const beforeFold = row.requests.length;

        armed = true;
        await deliver(emit, baselineFrame());
        unsubscribeEditor();
        const afterFold = saveSnapshot();
        const result = await hostSaves();

        expect({
          armed,
          afterFold,
          committed: result.committed,
          puts: requestsSince(row, beforeFold, 'PUT').map((put) => ({
            status: put.status,
            name: put.envelope?.body.name,
          })),
        }).toEqual({
          armed: false,
          afterFold: { dirty: true, label: 'Unsaved Changes' },
          committed: true,
          puts: [{ status: 200, name: 'Edited During Fold' }],
        });
      },
    );

    it('(n5) journal-native: after a committed fold, the refreshed record leaves the host clean', async () => {
      const { row, emit } = await mountLoadedHost();

      commitCoopCommand(row, { balance: SPENT_BALANCE });
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));

      expect({
        liveBalance: liveBalance(),
        baseVersion: useCampaignPersistenceStore.getState().baseVersion,
        save: saveSnapshot(),
      }).toEqual({
        liveBalance: SPENT_BALANCE,
        baseVersion: LOADED_VERSION + 1,
        save: { dirty: false, label: 'Saved' },
      });
    });

    // Master ruling 1 (review S3): a committed event's fold keeps the dirty
    // path; only server state installs clean. Observed while the record
    // refresh the commit starts is held, since that refresh's adoption is
    // what settles the flag afterwards.
    it('(n6) snapshot authority: a committed fold marks the host dirty', async () => {
      installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
      await deliver(emit, baselineFrame());
      const reads = holdPutResponses('GET');

      // The command commits to the journal only; the row stays put.
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      const afterFold = {
        liveBalance: liveBalance(),
        baseVersion: useCampaignPersistenceStore.getState().baseVersion,
        dirty: useCampaignPersistenceStore.getState().dirty,
      };
      reads.release();
      await settle();

      expect(afterFold).toEqual({
        liveBalance: SPENT_BALANCE,
        baseVersion: LOADED_VERSION,
        dirty: true,
      });
    });
  });

  describe('2.3.61: the host reads "Unsaved Changes" while its saved row is behind the server log', () => {
    /** The PUTs after the first `from` requests, as the server judged them. */
    const putsSince = (row: IFakeCampaignsRow, from: number) =>
      requestsSince(row, from, 'PUT').map((put) => ({
        status: put.status,
        foldSequence: put.foldSequence,
        balance: put.envelope?.body.finances.balance,
      }));

    it('(a) a full reload of a snapshot-authority campaign whose row is behind the log reads unsaved, and saved after the next host save', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });
      const beforeFold = row.requests.length;

      // The server log is at 3; the row holds what was saved through 1.
      await deliver(emit, baselineFrame(3, 1));
      const afterBaseline = saveSnapshot();
      const result = await hostSaves();

      expect({
        afterBaseline,
        liveBalance: liveBalance(),
        committed: result.committed,
        puts: putsSince(row, beforeFold),
        afterSave: saveSnapshot(),
      }).toEqual({
        afterBaseline: { dirty: true, label: 'Unsaved Changes' },
        liveBalance: START_BALANCE,
        committed: true,
        puts: [{ status: 200, foldSequence: 3, balance: START_BALANCE }],
        afterSave: { dirty: false, label: 'Saved' },
      });
    });

    it('(b) a baseline at saved-through stays clean, and a remount on the live transport stays clean and reads nothing', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });
      const beforeFold = row.requests.length;

      await deliver(emit, baselineFrame(3, 3));
      const afterBaseline = saveSnapshot();
      cleanup();
      mountSurface();
      await settle();

      expect({
        afterBaseline,
        afterRemount: saveSnapshot(),
        requests: row.requests.slice(beforeFold),
      }).toEqual({
        afterBaseline: { dirty: false, label: 'Saved' },
        afterRemount: { dirty: false, label: 'Saved' },
        requests: [],
      });
    });

    it('(c) snapshot authority: after a committed fold the refresh keeps "Unsaved Changes" until the next save', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });
      await deliver(emit, baselineFrame(0, 0));
      const beforeCommit = row.requests.length;

      // The command commits to the journal only; the row stays put.
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      const afterRefresh = {
        save: saveSnapshot(),
        reads: requestsSince(row, beforeCommit, 'GET').length,
        liveBalance: liveBalance(),
        baseVersion: useCampaignPersistenceStore.getState().baseVersion,
      };
      const result = await hostSaves();

      expect({
        afterRefresh,
        committed: result.committed,
        puts: putsSince(row, beforeCommit),
        afterSave: saveSnapshot(),
        toasts: toastMessages(),
      }).toEqual({
        afterRefresh: {
          save: { dirty: true, label: 'Unsaved Changes' },
          reads: 1,
          liveBalance: SPENT_BALANCE,
          baseVersion: LOADED_VERSION,
        },
        committed: true,
        puts: [{ status: 200, foldSequence: 1, balance: SPENT_BALANCE }],
        afterSave: { dirty: false, label: 'Saved' },
        toasts: [],
      });
    });

    it('(d) journal-native: a reload whose row is current reads saved, and a committed fold the refresh adopts stays clean', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });

      await deliver(emit, baselineFrame(2, 2));
      const afterBaseline = saveSnapshot();
      commitCoopCommand(row, { balance: SPENT_BALANCE });
      await deliver(emit, fundsChangedFrame(3, SPENT_BALANCE));

      expect({
        afterBaseline,
        afterRefresh: saveSnapshot(),
        liveBalance: liveBalance(),
        baseVersion: useCampaignPersistenceStore.getState().baseVersion,
      }).toEqual({
        afterBaseline: { dirty: false, label: 'Saved' },
        afterRefresh: { dirty: false, label: 'Saved' },
        liveBalance: SPENT_BALANCE,
        baseVersion: LOADED_VERSION + 1,
      });
    });

    // The safe default for a baseline from a server that does not stamp
    // saved-through: treat the row as current, which is main's behaviour.
    // Reading it as behind would make every reconnect pre-save before the
    // next day advance (2.3.45). A clean host's day advance does not save
    // first, so it publishes no checkpoint for the advance to race.
    it('(e) a baseline with no saved-through (an older server) installs clean, as before', async () => {
      const { row, emit } = await mountLoadedHost({ baseline: false });
      const beforeFold = row.requests.length;

      await deliver(emit, baselineFrame(3));

      expect({
        save: saveSnapshot(),
        liveBalance: liveBalance(),
        requests: row.requests.slice(beforeFold),
      }).toEqual({
        save: { dirty: false, label: 'Saved' },
        liveBalance: START_BALANCE,
        requests: [],
      });
    });

    describe('after a reload with a change the server never got', () => {
      /** The page goes away with `change` unsaved, and opens its own copy. */
      async function reloadedWith(change: (now: ICampaign) => ICampaign) {
        const { row } = await mountLoadedHost();
        const store = useCampaignStore();
        act(() => {
          store.setState({ campaign: change(store.getState().campaign!) });
        });
        cleanup();
        uninstallCampaignPersistenceWiring();
        useCampaignPersistenceStore.getState().reset();
        __resetCampaignPersistenceCoordinationForTests();
        resetCampaignStore();
        const emit = installTransport('host');
        useCampaignStore();
        installCampaignPersistenceWiring();
        await act(async () => {
          await useCampaignPersistenceStore
            .getState()
            .loadCampaign(CAMPAIGN_ID);
        });
        expect(saveSnapshot().dirty).toBe(true);
        mountSurface();
        await settle();
        return { row, emit, from: row.requests.length };
      }
      const rename = (now: ICampaign) => ({ ...now, name: 'New Name' });
      const pay = (now: ICampaign) => ({
        ...now,
        finances: { ...now.finances, balance: new Money(997_000) },
      });
      const page = () => ({
        name: useCampaignStore().getState().campaign?.name,
        balance: liveBalance(),
      });

      it('takes the baseline under a new name, and the first save names its revision', async () => {
        const { row, emit, from } = await reloadedWith(rename);
        await deliver(emit, baselineFrame(3, 1, SPENT_BALANCE));
        expect(page()).toEqual({ name: 'New Name', balance: SPENT_BALANCE });
        await hostSaves();
        expect(putsSince(row, from)).toEqual([
          { status: 200, foldSequence: 3, balance: SPENT_BALANCE },
        ]);
        expect(row.record.body.name).toBe('New Name');
        expect(saveSnapshot()).toEqual({ dirty: false, label: 'Saved' });
      });

      it('takes a spend under a new name, and the first save has both once', async () => {
        const { row, emit, from } = await reloadedWith(rename);
        await deliver(emit, baselineFrame(0, 0));
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        expect(page()).toEqual({ name: 'New Name', balance: SPENT_BALANCE });
        await hostSaves();
        expect(putsSince(row, from)).toEqual([
          { status: 200, foldSequence: 1, balance: SPENT_BALANCE },
        ]);
        expect(row.record.body.name).toBe('New Name');
        expect(saveSnapshot()).toEqual({ dirty: false, label: 'Saved' });
      });

      it('keeps the money of a newer row that refuses the save of a new name', async () => {
        const { row, emit } = await reloadedWith(rename);
        await deliver(emit, baselineFrame(0, 0));
        const { body, version } = row.record;
        row.record = {
          ...row.record,
          version: version + 1,
          body: { ...body, finances: { ...body.finances, balance: 990_000 } },
        };
        await hostSaves();
        expect(page()).toEqual({ name: 'GM Campaign', balance: 990_000 });
        await hostSaves();
        expect(row.record.body.finances.balance).toBe(990_000);
      });

      it('keeps a payment of the host until it is saved', async () => {
        const { row, emit, from } = await reloadedWith(pay);
        await deliver(emit, baselineFrame(0, 0));
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        expect(page().balance).toBe(997_000);
        await hostSaves();
        expect(putsSince(row, from)[0]).toMatchObject({ balance: 997_000 });
      });
    });
  });

  it('(p1) snapshot authority: after a co-op 409 rollback, a folded co-op spend survives the refresh and the next save', async () => {
    const { row, emit } = await mountLoadedHost();

    // Another writer (a second tab) saved the campaign: the row moved, and
    // the host's next save meets 409 and rolls back to that record.
    row.record = {
      ...row.record,
      version: row.record.version + 1,
      body: { ...row.record.body, name: 'Other Tab' },
    };
    await hostSaves();
    const cachedKeyAfterRollback =
      useCampaignStore().getState().cachedCampaignKey;
    const baseVersionAfterRollback =
      useCampaignPersistenceStore.getState().baseVersion;
    toastMock.mockReset();
    const beforeCommit = row.requests.length;

    // Snapshot authority: the co-op spend commits to the journal only.
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
    const liveBalanceAfterFrame = liveBalance();
    const result = await hostSaves();

    expect({
      baseVersionAfterRollback,
      cachedKeyAfterRollback,
      readsAfterCommit: requestsSince(row, beforeCommit, 'GET').length,
      liveBalanceAfterFrame,
      puts: requestsSince(row, beforeCommit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
        balance: put.envelope?.body.finances.balance,
      })),
      committed: result.committed,
      storedBalance: row.record.body.finances.balance,
      toasts: toastMessages(),
    }).toEqual({
      baseVersionAfterRollback: LOADED_VERSION + 1,
      cachedKeyAfterRollback: {
        instanceId: INSTANCE_ID,
        revision: LOADED_VERSION + 1,
      },
      readsAfterCommit: 1,
      liveBalanceAfterFrame: SPENT_BALANCE,
      puts: [
        {
          status: 200,
          baseVersion: LOADED_VERSION + 1,
          balance: SPENT_BALANCE,
        },
      ],
      committed: true,
      storedBalance: SPENT_BALANCE,
      toasts: [],
    });
  });

  describe('a saved row newer than the page is read after a co-op commit', () => {
    /** Another tab of the host saved `body` over the row. */
    function otherTabSaves(
      row: IFakeCampaignsRow,
      body: Partial<SerializedCampaign['body']>,
    ): void {
      row.record = {
        ...row.record,
        version: row.record.version + 1,
        body: { ...row.record.body, ...body },
      };
    }
    async function mountedOn(rowFollowsLog: boolean) {
      const host = await mountLoadedHost({ baseline: false });
      await deliver(
        host.emit,
        baselineFrame(0, 0, START_BALANCE, 0, rowFollowsLog),
      );
      return host;
    }
    const saved = (row: IFakeCampaignsRow) => ({
      version: row.record.version,
      name: row.record.body.name,
      balance: row.record.body.finances.balance,
      date: row.record.body.currentDate,
    });

    it('(q1) snapshot authority: the row lacks the spend, which stays on the page, unsaved, and is in the next save', async () => {
      const { row, emit } = await mountedOn(false);
      otherTabSaves(row, { name: 'Other Tab' });
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));

      expect(liveBalance()).toBe(SPENT_BALANCE);
      expect(saveSnapshot()).toEqual({ dirty: true, label: 'Unsaved Changes' });
      await hostSaves();
      expect(saved(row)).toEqual({
        version: LOADED_VERSION + 2,
        name: 'Other Tab',
        balance: SPENT_BALANCE,
        date: START_DATE,
      });
      expect(saveSnapshot().dirty).toBe(false);
    });

    it('(q2) snapshot authority: a save refused because of the newer row takes back the edit, not the spend', async () => {
      const { row, emit } = await mountedOn(false);
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      otherTabSaves(row, { name: 'Other Tab' });
      await hostEdits({ name: 'Refused Edit' });
      await hostSaves();

      expect(liveBalance()).toBe(SPENT_BALANCE);
      await hostSaves();
      expect(saved(row)).toMatchObject({
        name: 'Other Tab',
        balance: SPENT_BALANCE,
      });
    });

    it('(q3) snapshot authority: a day the row lacks stays on the page', async () => {
      const { row, emit } = await mountedOn(false);
      otherTabSaves(row, { name: 'Other Tab' });
      await deliver(emit, dayAdvancedFrame(1, 1));
      await hostSaves();
      expect(saved(row)).toMatchObject({
        name: 'Other Tab',
        date: '3025-01-02T00:00:00.000Z',
      });
    });

    it('(q4) journal-native: the row holds a later command already, and its balance stays', async () => {
      const { row, emit } = await mountedOn(true);
      const later = SPENT_BALANCE - 7_000;
      commitCoopCommand(row, { balance: SPENT_BALANCE });
      commitCoopCommand(row, { balance: later });
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));

      expect(liveBalance()).toBe(later);
      expect(saveSnapshot().dirty).toBe(false);
      await deliver(emit, fundsChangedFrame(2, later));
      expect(liveBalance()).toBe(later);
    });

    it('(q5) snapshot authority: money the host changed and saved after the spend is not put back', async () => {
      const { row, emit } = await mountedOn(false);
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      const own = SPENT_BALANCE - 3_000;
      const { finances } = useCampaignStore().getState().campaign!;
      await hostEdits({ finances: { ...finances, balance: new Money(own) } });
      await hostSaves();
      otherTabSaves(row, { name: 'Other Tab' });
      await act(async () => {
        await useCampaignPersistenceStore
          .getState()
          .refreshAfterCommittedCommand({
            kind: 'committed',
            state: { campaignId: CAMPAIGN_ID },
          });
      });
      await settle();

      expect(useCampaignStore().getState().campaign?.name).toBe('Other Tab');
      expect(liveBalance()).toBe(own);
      expect(saveSnapshot().dirty).toBe(false);
    });

    it('(q6) snapshot authority: an edit made as soon as the row is read stays with the spend', async () => {
      const { row, emit } = await mountedOn(false);
      otherTabSaves(row, { name: 'Other Tab' });
      const store = useCampaignStore();
      const off = store.subscribe(({ campaign }) => {
        if (campaign?.name !== 'Other Tab') return;
        off();
        store.setState({ campaign: { ...campaign, name: 'Edited Then' } });
      });
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      await hostSaves();
      expect(saved(row)).toMatchObject({
        name: 'Edited Then',
        balance: SPENT_BALANCE,
      });
    });

    it('(q8) snapshot authority: a failed save takes back the edit, not the spend', async () => {
      const { row, emit } = await mountedOn(false);
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      jest.mocked(globalThis.fetch).mockImplementationOnce(() =>
        Promise.resolve({
          ok: false,
          status: 400,
          json: async () => ({ error: 'refused' }),
        } as Response),
      );
      await hostEdits({ name: 'Refused Edit' });
      expect((await hostSaves()).committed).toBe(true);
      expect(saved(row)).toMatchObject({
        name: 'GM Campaign',
        balance: SPENT_BALANCE,
      });
    });

    describe('snapshot authority: what the page takes back also leaves its save', () => {
      /** An edit whose own save has not been asked for yet. */
      const edits = (change: (campaign: ICampaign) => Partial<ICampaign>) =>
        act(() => {
          const store = useCampaignStore();
          const campaign = store.getState().campaign!;
          store.setState({ campaign: { ...campaign, ...change(campaign) } });
        });
      const renames = (name: string) => edits(() => ({ name }));
      const pays = (amount: number) =>
        edits(({ finances }) => ({
          finances: {
            ...finances,
            balance: new Money(finances.balance.amount - amount),
          },
        }));
      const ORDER = START_BALANCE - SPENT_BALANCE;

      /** The page leaves, and its connection closes. */
      function leaveRoom(): void {
        cleanup();
        _resetCampaignSyncTransportsForTest();
      }
      async function join(...frames: IServerMessage[]): Promise<EmitFrame> {
        const emit = installTransport('host');
        mountSurface();
        await settle();
        for (const frame of frames) await deliver(emit, frame);
        return emit;
      }
      const readsRow = () =>
        act(async () => {
          await useCampaignPersistenceStore
            .getState()
            .refreshAfterCommittedCommand({
              kind: 'committed',
              state: { campaignId: CAMPAIGN_ID },
            });
        });
      /** The server answers nothing until the returned function runs. */
      function serverFails(): () => void {
        const fetch = jest.mocked(globalThis.fetch);
        const serve = fetch.getMockImplementation()!;
        fetch.mockImplementation(() =>
          Promise.resolve({
            ok: false,
            status: 503,
            json: async () => ({}),
          } as Response),
        );
        return () => fetch.mockImplementation(serve);
      }
      const claims = (row: IFakeCampaignsRow, from: number) =>
        requestsSince(row, from, 'PUT').map((put) => [
          put.foldSequence,
          put.envelope?.body.finances.balance,
        ]);

      it.each([
        ['the same connection', 'a failed save'],
        ['a new connection', 'a failed save'],
        ['the same connection', 'a newer row that refused the save'],
        ['a new connection', 'a newer row that refused the save'],
        ['the same connection', 'a read of the row'],
        ['a new connection', 'a read of the row'],
      ])(
        '(q10) an order installed on %s and taken back by %s after it closed is charged once',
        async (where, how) => {
          const host = await mountedOn(false);
          let { emit } = host;
          const { row } = host;
          if (where === 'a new connection') {
            leaveRoom();
            renames('Unsaved Name');
            emit = await join(baselineFrame(0, 0, START_BALANCE, 0, false));
          }
          // The read that follows an order fails too, so the row stays the last
          // saved copy.
          const serverWorks =
            how === 'a failed save' ? serverFails() : () => undefined;
          await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
          expect(liveBalance()).toBe(SPENT_BALANCE);
          leaveRoom();

          if (how === 'a failed save') {
            expect((await hostSaves()).committed).toBe(false);
            serverWorks();
          } else {
            otherTabSaves(row, { name: 'Other Tab' });
            if (how === 'a read of the row') await readsRow();
            else expect((await hostSaves()).committed).toBe(false);
          }
          expect(liveBalance()).toBe(START_BALANCE);

          // The page lacks the order now, so its save must not claim it.
          let from = row.requests.length;
          renames('Next');
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[undefined, START_BALANCE]]);

          // The server still counts it as owed, and the room brings it back.
          await join(baselineFrame(1, 0, SPENT_BALANCE, 0, false));
          expect(liveBalance()).toBe(SPENT_BALANCE);
          // An equal payment of the host is another payment.
          pays(ORDER);
          from = row.requests.length;
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[1, SPENT_BALANCE - ORDER]]);
          expect(saved(row).name).toBe('Next');
        },
      );

      it('(q11) an order after the page took one back does not claim that one', async () => {
        const { row, emit } = await mountedOn(false);
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        leaveRoom();
        otherTabSaves(row, { name: 'Other Tab' });
        await readsRow();
        // The server recorded nothing, and a baseline brings both orders.
        await join(baselineFrame(2, 0, SPENT_BALANCE - ORDER, 0, false));
        const from = row.requests.length;
        expect((await hostSaves()).committed).toBe(true);
        expect(claims(row, from)).toEqual([[2, SPENT_BALANCE - ORDER]]);
      });

      it.each([[[]], [['battle']]])(
        '(q14) a failed save after the page read its unmoved row again claims no order, with %j waiting',
        async (battles) => {
          const { row, emit } = await mountedOn(false);
          // The page reads the row it has, and keeps its own copy with the order.
          await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
          leaveRoom();
          const waiting = () =>
            useCampaignStore()
              .getState()
              .pendingBattleOutcomes.map(({ matchId }) => matchId);
          for (const battle of battles)
            act(() =>
              useCampaignStore()
                .getState()
                .enqueueOutcome(emptyCombatOutcome(battle)),
            );
          renames('Refused');
          const serverWorks = serverFails();
          expect((await hostSaves()).committed).toBe(false);
          serverWorks();
          // It goes back to the row, which lacks the order.
          expect([liveBalance(), waiting()]).toEqual([START_BALANCE, battles]);
          let from = row.requests.length;
          renames('Next');
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[undefined, START_BALANCE]]);

          await join(baselineFrame(1, 0, SPENT_BALANCE, 0, false));
          expect([liveBalance(), waiting()]).toEqual([SPENT_BALANCE, battles]);
          from = row.requests.length;
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[1, SPENT_BALANCE]]);
        },
      );

      it.each([
        ['a server that says the row stands beside the log', false],
        ['an older server', undefined],
      ])(
        '(q16) with %s, a connection that puts an order back also puts its revision back',
        async (_server, rowFollowsLog) => {
          const { row, emit } = await mountLoadedHost({ baseline: false });
          await deliver(
            emit,
            baselineFrame(0, 0, START_BALANCE, 0, rowFollowsLog),
          );
          renames('Refused');
          const serverWorks = serverFails();
          await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
          expect((await hostSaves()).committed).toBe(false);
          serverWorks();
          expect(useCampaignStore().getState().campaign?.name).toBe(
            'GM Campaign',
          );
          expect(liveBalance()).toBe(SPENT_BALANCE);
          const from = row.requests.length;
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[1, SPENT_BALANCE]]);
        },
      );

      it('(q17) a page that comes back to its connection puts an order back with its revision', async () => {
        const { row, emit } = await mountLoadedHost();
        const leave = registerCampaignSyncTransport(
          connectMock.mock.results.at(-1)!.value as ICampaignSyncTransport,
        );
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        otherTabSaves(row, { name: 'Other Tab' });
        await readsRow();
        await settle();
        expect(liveBalance()).toBe(START_BALANCE);
        cleanup();
        mountSurface();
        await settle();
        leave();
        expect(liveBalance()).toBe(SPENT_BALANCE);
        const from = row.requests.length;
        renames('Next');
        expect((await hostSaves()).committed).toBe(true);
        expect(claims(row, from)).toEqual([[1, SPENT_BALANCE]]);
      });

      it('(q18) after a failed save an order shows at once under the next unsaved name', async () => {
        const { emit } = await mountedOn(false);
        const serverWorks = serverFails();
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        leaveRoom();
        expect((await hostSaves()).committed).toBe(false);
        expect(liveBalance()).toBe(START_BALANCE);
        renames('Next');
        await join(baselineFrame(1, 0, SPENT_BALANCE, 0, false));
        serverWorks();
        expect(useCampaignStore().getState().campaign?.name).toBe('Next');
        expect(liveBalance()).toBe(SPENT_BALANCE);
      });

      it('(q15) an event that changes nothing does not claim an order the page lacks', async () => {
        // A server that does not say whether the row follows the log.
        const { row, emit } = await mountLoadedHost();
        await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
        otherTabSaves(row, { name: 'Other Tab' });
        await readsRow();
        await settle();
        expect(liveBalance()).toBe(START_BALANCE);
        const serverWorks = serverFails();
        await deliver(emit, dayAdvancedFrame(2, 0));
        serverWorks();
        const from = row.requests.length;
        renames('Next');
        expect((await hostSaves()).committed).toBe(true);
        expect(claims(row, from)).toEqual([[undefined, START_BALANCE]]);
      });

      describe('with a day', () => {
        afterEach(() => _resetDayPipeline());

        it.each([
          'stays connected',
          'has lost its connection',
          'has lost another connection since',
        ])(
          '(q12) a refused day that takes an order and an edit back leaves both out, and the page %s',
          async (how) => {
            const { row, emit } = await mountedOn(false);
            // The day and the edit change the same part, so the edit goes too.
            getDayPipeline().register({
              id: 'q12-name',
              phase: DayPhase.EVENTS,
              displayName: 'Name',
              process: (campaign) => ({
                campaign: { ...campaign, name: 'Name of the Day' },
                events: [],
              }),
            });
            const serve = jest
              .mocked(globalThis.fetch)
              .getMockImplementation()!;
            let refuse = () => {};
            jest.mocked(globalThis.fetch).mockImplementation((input, init) =>
              init?.method === 'PUT'
                ? new Promise<Response>((resolve) => {
                    refuse = () =>
                      resolve({
                        ok: false,
                        status: 403,
                        json: async () => ({
                          error: 'refused',
                          kind: 'refused',
                          code: 'CAMPAIGN_NOT_CONVERGED',
                          reason: 'campaign-not-converged',
                        }),
                      } as Response);
                  })
                : serve(input, init),
            );
            let day: unknown;
            await act(async () => {
              day = useCampaignStore().getState().advanceDay(true);
            });
            await settle();
            expect(useCampaignStore().getState().campaign?.name).toBe(
              'Name of the Day',
            );
            await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
            expect(liveBalance()).toBe(SPENT_BALANCE);
            renames('Edited');
            if (how !== 'stays connected') leaveRoom();
            if (how === 'has lost another connection since') {
              // The server was restored, and its numbers mean other orders.
              await join(baselineFrame(1, 0, SPENT_BALANCE + 20_000, 0, false));
              leaveRoom();
            }
            await act(async () => {
              refuse();
              expect(await day).toBeNull();
            });
            await settle();
            jest.mocked(globalThis.fetch).mockImplementation(serve);

            const campaign = useCampaignStore().getState().campaign!;
            expect(campaign.name).toBe('GM Campaign');
            expect(campaign.currentDate).toEqual(new Date(START_DATE));
            const isLive = how === 'stays connected';
            // The connection puts the order back; without one it stays owed.
            const balance = isLive ? SPENT_BALANCE : START_BALANCE;
            expect(liveBalance()).toBe(balance);
            const from = row.requests.length;
            renames('Next');
            expect((await hostSaves()).committed).toBe(true);
            const claimed = {
              'stays connected': 1,
              'has lost its connection': 0,
              'has lost another connection since': undefined,
            }[how];
            expect(claims(row, from)).toEqual([[claimed, balance]]);
          },
        );

        it('(q13) a day the save queue takes back from under an order leaves the order to be put back', async () => {
          const { row, emit } = await mountedOn(false);
          const store = useCampaignStore();
          const { getState: get, setState: set } = store;
          const snapshot = captureDayAdvanceSnapshot(get, get().campaign!);
          let taken: number | undefined;
          await act(async () => {
            await commitDay(
              set,
              get,
              snapshot,
              () => {
                set({
                  campaign: {
                    ...get().campaign!,
                    currentDate: new Date(NEXT_DAY),
                  },
                });
                recordStoredCampaign(snapshot, get().campaign);
                return {
                  committedReport: {},
                  outcomeErrorToasts: [],
                  events: [],
                } as unknown as IAppliedDay;
              },
              () => undefined,
              async ({ undoDay }) => {
                await Promise.resolve();
                emit(fundsChangedFrame(1, SPENT_BALANCE));
                expect(liveBalance()).toBe(SPENT_BALANCE);
                undoDay();
                taken = liveBalance();
                return { committed: false, reason: 'no answer' };
              },
            );
          });
          await settle();
          expect(taken).toBe(START_BALANCE);
          expect(get().campaign!.currentDate).toEqual(new Date(START_DATE));
          expect(liveBalance()).toBe(SPENT_BALANCE);
          const from = row.requests.length;
          renames('Next');
          expect((await hostSaves()).committed).toBe(true);
          expect(claims(row, from)).toEqual([[1, SPENT_BALANCE]]);
        });
      });
    });

    it('(q9) snapshot authority: money another tab changed stays when the page owes the row no event', async () => {
      const { row } = await mountedOn(false);
      const store = useCampaignStore();
      act(() => {
        const campaign = store.getState().campaign!;
        store.setState({ campaign: { ...campaign, name: 'Unsaved Name' } });
      });
      const { finances } = row.record.body;
      otherTabSaves(row, { finances: { ...finances, balance: 990_000 } });
      await act(async () => {
        await useCampaignPersistenceStore
          .getState()
          .refreshAfterCommittedCommand({
            kind: 'committed',
            state: { campaignId: CAMPAIGN_ID },
          });
      });
      await settle();
      expect(liveBalance()).toBe(990_000);
      expect(saveSnapshot().dirty).toBe(false);
    });

    it('(q7) snapshot authority: a row read while another page was open does not cost the spend', async () => {
      const { row, emit } = await mountedOn(false);
      // The live connection, which a page that comes back continues on.
      const leave = registerCampaignSyncTransport(
        connectMock.mock.results.at(-1)!.value as ICampaignSyncTransport,
      );
      await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
      cleanup();
      otherTabSaves(row, { name: 'Other Tab' });
      await act(async () => {
        await useCampaignPersistenceStore
          .getState()
          .refreshAfterCommittedCommand({
            kind: 'committed',
            state: { campaignId: CAMPAIGN_ID },
          });
      });
      // The connection puts the spend back without waiting for the page.
      expect(liveBalance()).toBe(SPENT_BALANCE);
      mountSurface();
      await settle();
      leave();
      expect(liveBalance()).toBe(SPENT_BALANCE);
      expect(saveSnapshot().dirty).toBe(true);
      await hostSaves();
      expect(saved(row)).toMatchObject({
        name: 'Other Tab',
        balance: SPENT_BALANCE,
      });
    });
  });

  it('(p2) snapshot authority: a co-op spend folded while the host rename is in flight survives the refresh and the next save', async () => {
    const { row, emit } = await mountLoadedHost();
    const beforeEdit = row.requests.length;

    // The rename's PUT is written at the next version; its answer is held.
    const hold = holdPutResponses();
    const rename = await hostStartsRename('Renamed');
    // Snapshot authority: the co-op spend commits to the journal only.
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
    const liveBalanceWhileSaveInFlight = liveBalance();
    await act(async () => {
      hold.release();
      await rename.done;
    });
    await settle();
    const liveBalanceAfterRelease = liveBalance();
    const result = await hostSaves();

    expect({
      liveBalanceWhileSaveInFlight,
      liveBalanceAfterRelease,
      puts: requestsSince(row, beforeEdit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
        name: put.envelope?.body.name,
        balance: put.envelope?.body.finances.balance,
      })),
      committed: result.committed,
      storedName: row.record.body.name,
      storedBalance: row.record.body.finances.balance,
      toasts: toastMessages(),
    }).toEqual({
      liveBalanceWhileSaveInFlight: SPENT_BALANCE,
      liveBalanceAfterRelease: SPENT_BALANCE,
      puts: [
        {
          status: 200,
          baseVersion: LOADED_VERSION,
          name: 'Renamed',
          balance: START_BALANCE,
        },
        {
          status: 200,
          baseVersion: LOADED_VERSION + 1,
          name: 'Renamed',
          balance: SPENT_BALANCE,
        },
      ],
      committed: true,
      storedName: 'Renamed',
      storedBalance: SPENT_BALANCE,
      toasts: [],
    });
  });

  it('(p3) journal-native: a co-op spend committed while the host rename is in flight leaves the host saving at the rewritten version', async () => {
    const { row, emit } = await mountLoadedHost();
    const beforeEdit = row.requests.length;

    // The rename lands first (its answer held); the co-op spend then
    // commits and rewrites the row at the next version.
    const hold = holdPutResponses();
    const rename = await hostStartsRename('Renamed');
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
    await act(async () => {
      hold.release();
      await rename.done;
    });
    await settle();
    const baseVersionAfterRelease =
      useCampaignPersistenceStore.getState().baseVersion;
    const result = await hostSaves();

    expect({
      baseVersionAfterRelease,
      puts: requestsSince(row, beforeEdit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
      })),
      committed: result.committed,
      saveState: useCampaignPersistenceStore.getState().saveState,
      liveName: useCampaignStore().getState().campaign?.name,
      liveBalance: liveBalance(),
      storedName: row.record.body.name,
      storedBalance: row.record.body.finances.balance,
      toasts: toastMessages(),
    }).toEqual({
      baseVersionAfterRelease: LOADED_VERSION + 2,
      puts: [
        { status: 200, baseVersion: LOADED_VERSION },
        { status: 200, baseVersion: LOADED_VERSION + 2 },
      ],
      committed: true,
      saveState: 'saved',
      liveName: 'Renamed',
      liveBalance: SPENT_BALANCE,
      storedName: 'Renamed',
      storedBalance: SPENT_BALANCE,
      toasts: [],
    });
  });
});
