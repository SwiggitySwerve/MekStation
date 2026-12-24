/**
 * The co-op host adopts the saved record's new version after it folds a
 * committed co-op update (roadmap unit U35f; owner decision
 * OD-u35d-server-and-host-fix, host half).
 *
 * On a journal-native campaign every committed co-op command rewrites the
 * campaigns row at the next version inside its append's transaction
 * (U35e). The host browser folds the committed frame into its own campaign
 * object but kept the row version it held before the command, so its next
 * whole-envelope save carried a stale compare-and-swap token: the server
 * answered 409 and the persistence store rolled the co-op host back with a
 * "save was refused" toast. These rows drive the real campaign store, the
 * real persistence store and its dirty wiring through the connected
 * surface; only the socket and the network are faked. The network is a
 * campaigns row that answers a GET with its record and a PUT with the
 * compare-and-swap the item route performs; a co-op commit is modelled as
 * U35e's rewrite of that row plus the frame the server broadcasts.
 */

import { act, cleanup, render } from '@testing-library/react';
import React from 'react';

import type {
  CampaignSyncFrameHandler,
  ICampaignSyncTransport,
  ICampaignSyncWebSocket,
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
  APPLICATION_CONFIRMATION_TIMEOUT_MS,
  connectCampaignSyncTransport,
  connectStoredCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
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
function baselineFrame(revision = 0, savedThrough?: number): IServerMessage {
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
        state: {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance: START_BALANCE,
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
function checkpointFrame(revision: number): IServerMessage {
  return baselineFrame(revision);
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
): Promise<{ readonly done: Promise<void> }> {
  let done: Promise<void> = Promise.resolve();
  await act(async () => {
    done = Promise.resolve(
      useCampaignStore().getState().updateCampaign({ name }),
    );
  });
  await settle();
  return { done };
}

// This browser hosts the session, as one that started it does.
beforeEach(() => rememberHostedCoopMatch(MATCH_ID, 'host-player'));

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
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());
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
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());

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
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());
    const beforeFrame = row.requests.length;

    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE, OTHER_CAMPAIGN_ID));

    expect(row.requests.slice(beforeFrame)).toHaveLength(0);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      LOADED_VERSION,
    );
  });

  it('(b) the hydration baseline a (re)connect sends does not read the record', async () => {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    const beforeFrame = row.requests.length;

    await deliver(emit, baselineFrame());

    // Folded and projected (the host view holds the baseline balance)...
    expect(liveBalance()).toBe(START_BALANCE);
    // ...but a baseline is not a commit, so nothing was read.
    expect(row.requests.slice(beforeFrame)).toHaveLength(0);
  });

  describe('2.3.45: server state the host folds is not an unsaved edit', () => {
    const saveSnapshot = () => {
      const state = useCampaignPersistenceStore.getState();
      return { dirty: state.dirty, label: describeSaveState(state).label };
    };

    /** A host edit on the store, as a page control makes it, not yet saved. */
    function hostEditsUnsaved(updates: Partial<ICampaign>): void {
      const store = useCampaignStore();
      const campaign = store.getState().campaign;
      if (!campaign) throw new Error('no campaign loaded');
      act(() => {
        store.setState({ campaign: { ...campaign, ...updates } });
      });
    }

    it("(n1) the baseline a (re)connect sends leaves the host's record clean", async () => {
      installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
      const beforeFold = saveSnapshot();

      await deliver(emit, baselineFrame());

      expect(liveBalance()).toBe(START_BALANCE);
      expect(beforeFold.dirty).toBe(false);
      // Not "Unsaved changes": a clean host's day advance does not save
      // first, so it publishes no checkpoint for the advance to race.
      expect(saveSnapshot()).toEqual(beforeFold);
    });

    it("(n2) the checkpoint echoing the host's own save leaves it clean", async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
      await deliver(emit, baselineFrame());
      await hostEdits({ name: 'Renamed Command' });
      expect(row.record.body.name).toBe('Renamed Command');
      const afterSave = saveSnapshot();

      await deliver(emit, checkpointFrame(1));

      expect(afterSave).toEqual({ dirty: false, label: 'Saved' });
      expect(saveSnapshot()).toEqual(afterSave);
    });

    it('(n3) an edit made just before the fold stays unsaved and is saved', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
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
        afterFold: { dirty: true, label: 'Unsaved changes' },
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
          afterFold: { dirty: true, label: 'Unsaved changes' },
          committed: true,
          puts: [{ status: 200, name: 'Edited During Fold' }],
        });
      },
    );

    it('(n5) journal-native: after a committed fold, the refreshed record leaves the host clean', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
      await deliver(emit, baselineFrame());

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

  describe('2.3.61: the host reads "Unsaved changes" while its saved row is behind the server log', () => {
    const saveSnapshot = () => {
      const state = useCampaignPersistenceStore.getState();
      return { dirty: state.dirty, label: describeSaveState(state).label };
    };

    /** The PUTs after the first `from` requests, as the server judged them. */
    const putsSince = (row: IFakeCampaignsRow, from: number) =>
      requestsSince(row, from, 'PUT').map((put) => ({
        status: put.status,
        foldSequence: put.foldSequence,
        balance: put.envelope?.body.finances.balance,
      }));

    it('(a) a full reload of a snapshot-authority campaign whose row is behind the log reads unsaved, and saved after the next host save', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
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
        afterBaseline: { dirty: true, label: 'Unsaved changes' },
        liveBalance: START_BALANCE,
        committed: true,
        puts: [{ status: 200, foldSequence: 3, balance: START_BALANCE }],
        afterSave: { dirty: false, label: 'Saved' },
      });
    });

    it('(b) a baseline at saved-through stays clean, and a remount on the live transport stays clean and reads nothing', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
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

    it('(c) snapshot authority: after a committed fold the refresh keeps "Unsaved changes" until the next save', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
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
      }).toEqual({
        afterRefresh: {
          save: { dirty: true, label: 'Unsaved changes' },
          reads: 1,
          liveBalance: SPENT_BALANCE,
          baseVersion: LOADED_VERSION,
        },
        committed: true,
        puts: [{ status: 200, foldSequence: 1, balance: SPENT_BALANCE }],
        afterSave: { dirty: false, label: 'Saved' },
      });
    });

    it('(d) journal-native: a reload whose row is current reads saved, and a committed fold the refresh adopts stays clean', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();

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
    // next day advance (2.3.45).
    it('(e) a baseline with no saved-through (an older server) installs clean, as before', async () => {
      const row = installCampaignsRow(loadedRecord(hostCampaign()));
      await loadAs(hostCampaign());
      const emit = installTransport('host');
      mountSurface();
      await settle();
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
  });

  it('(s) a snapshot-authority campaign, whose row a co-op command does not move, keeps the folded balance and saves it at the version it holds', async () => {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());
    const beforeCommit = row.requests.length;

    // Snapshot authority (every co-op campaign while the journal flag is
    // false): the command commits to the journal, the row stays put.
    await deliver(emit, fundsChangedFrame(1, SPENT_BALANCE));
    const readsAfterCommit = requestsSince(row, beforeCommit, 'GET').length;
    const baseVersionAfterFold =
      useCampaignPersistenceStore.getState().baseVersion;
    const liveBalanceAfterFold = liveBalance();

    const result = await hostSaves();

    expect({
      readsAfterCommit,
      baseVersionAfterFold,
      liveBalanceAfterFold,
      puts: requestsSince(row, beforeCommit, 'PUT').map((put) => ({
        status: put.status,
        baseVersion: put.baseVersion,
        balance: put.envelope?.body.finances.balance,
      })),
      committed: result.committed,
      toasts: toastMessages(),
    }).toEqual({
      readsAfterCommit: 1,
      baseVersionAfterFold: LOADED_VERSION,
      liveBalanceAfterFold: SPENT_BALANCE,
      puts: [
        { status: 200, baseVersion: LOADED_VERSION, balance: SPENT_BALANCE },
      ],
      committed: true,
      toasts: [],
    });
  });

  it('(p1) snapshot authority: after a co-op 409 rollback, a folded co-op spend survives the refresh and the next save', async () => {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());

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

  it('(p2) snapshot authority: a co-op spend folded while the host rename is in flight survives the refresh and the next save', async () => {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());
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
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const emit = installTransport('host');
    mountSurface();
    await settle();
    await deliver(emit, baselineFrame());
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

// --- P2CF2: the GM's receipt consumer awaits the guarded record refresh ---

interface IMockSocket extends ICampaignSyncWebSocket {
  readonly sentRaw: string[];
  /** What the host held when each frame left: row version and live balance. */
  readonly heldAtSend: {
    readonly baseVersion: number;
    readonly balance: number | undefined;
  }[];
  inject(message: unknown): void;
}

interface IBoundConnection {
  readonly sockets: IMockSocket[];
  readonly transports: ICampaignSyncTransport[];
  readonly connects: IConnectStoredCampaignSyncOptions[];
  readonly inject: (message: unknown) => void;
  /** Each receipt ACK on socket `index` with what the host held when it left. */
  readonly acks: (index?: number) => {
    readonly receiptId: string;
    readonly baseVersion: number;
    readonly balance: number | undefined;
  }[];
}

function mockSocket(): IMockSocket {
  const socket: IMockSocket = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    sentRaw: [],
    heldAtSend: [],
    send(data: string) {
      socket.sentRaw.push(data);
      socket.heldAtSend.push({
        baseVersion: useCampaignPersistenceStore.getState().baseVersion,
        balance: liveBalance(),
      });
    },
    close() {
      socket.readyState = 3;
      socket.onclose?.({});
    },
    inject(message: unknown) {
      socket.onmessage?.({ data: JSON.stringify(message) });
    },
  };
  return socket;
}

/**
 * Every host connect gets a REAL transport bound to the campaign over a
 * mock socket, as Task 14 will bind every creator. Production creators
 * stay unbound in Task 13.
 */
function installBoundTransport(): IBoundConnection {
  const sockets: IMockSocket[] = [];
  const transports: ICampaignSyncTransport[] = [];
  const connects: IConnectStoredCampaignSyncOptions[] = [];
  connectMock.mockImplementation((input) => {
    connects.push(input);
    const transport = connectCampaignSyncTransport({
      expectedCampaignId: CAMPAIGN_ID,
      matchId: MATCH_ID,
      role: 'host',
      playerId: 'host-player',
      wireToken: 'wire-token',
      roomCode: input.roomCode,
      socketFactory: () => {
        const socket = mockSocket();
        sockets.push(socket);
        return socket;
      },
    });
    sockets[sockets.length - 1].onopen?.({});
    transports.push(transport);
    return transport;
  });
  return {
    sockets,
    transports,
    connects,
    inject: (message) => sockets[sockets.length - 1].inject(message),
    acks: (index = sockets.length - 1) =>
      sockets[index].sentRaw.flatMap((raw, at) => {
        const frame = JSON.parse(raw) as {
          readonly kind: string;
          readonly appliedView?: { readonly receiptId: string };
        };
        return frame.kind === 'CampaignAck' && frame.appliedView
          ? [
              {
                receiptId: frame.appliedView.receiptId,
                ...sockets[index].heldAtSend[at],
              },
            ]
          : [];
      }),
  };
}

function baselineOffer(viewId: string, balance: number): IServerMessage {
  const frame = baselineFrame() as {
    event: { payload: Record<string, unknown> };
  };
  return {
    ...frame,
    event: {
      ...frame.event,
      payload: {
        matchId: MATCH_ID,
        state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance },
      },
    },
    hydrationFacts: [],
    appliedView: { viewId, receiptId: `${viewId}-r0`, previousReceiptId: null },
  } as unknown as IServerMessage;
}

function linkedOffer(
  viewId: string,
  n: number,
  frame: IServerMessage,
): IServerMessage {
  return {
    ...frame,
    appliedView: {
      viewId,
      receiptId: `${viewId}-r${n}`,
      previousReceiptId: `${viewId}-r${n - 1}`,
    },
  } as IServerMessage;
}

const realRefresh =
  useCampaignPersistenceStore.getState().refreshAfterCommittedCommand;

/** Captures every guarded refresh the consumer starts, forwarding the real promise. */
function captureRefreshes(): Promise<boolean>[] {
  const refreshes: Promise<boolean>[] = [];
  useCampaignPersistenceStore.setState({
    refreshAfterCommittedCommand: (ack, context) => {
      const refresh = realRefresh(ack, context);
      refreshes.push(refresh);
      return refresh;
    },
  });
  return refreshes;
}

/** Holds every GET response until `release` is called. */
function holdGetResponses(): { readonly release: () => void } {
  const spy = globalThis.fetch as unknown as jest.Mock;
  const inner = spy.getMockImplementation() as (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
  const held: Array<() => void> = [];
  spy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(init?.method ?? 'GET').toUpperCase() !== 'GET') {
      return inner(input, init);
    }
    return new Promise<Response>((resolve) => {
      held.push(() => resolve(inner(input, init)));
    });
  });
  return {
    release: () => {
      spy.mockImplementation(inner);
      held.splice(0).forEach((resolve) => resolve());
    },
  };
}

async function inject(
  connection: IBoundConnection,
  ...frames: IServerMessage[]
): Promise<void> {
  await act(async () => {
    frames.forEach(connection.inject);
  });
}

/** Waits a bounded number of turns for an owner step the row can observe. */
async function until(reached: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !reached(); turn += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  if (!reached()) throw new Error('the awaited owner step never happened');
}

/** Makes confirmApplied throw on `receiptId` for every later connect. */
function throwOnConfirm(receiptId: string): void {
  const connect = connectMock.getMockImplementation();
  if (!connect) throw new Error('install the bound transport first');
  connectMock.mockImplementation((input) => {
    const transport = connect(input);
    const confirm = transport?.confirmApplied;
    if (transport && confirm) {
      (transport as { confirmApplied: typeof confirm }).confirmApplied = (
        offer,
        outcome,
      ) => {
        if (offer.appliedView.receiptId === receiptId) {
          throw new Error('confirmation threw');
        }
        return confirm(offer, outcome);
      };
    }
    return transport;
  });
}

/** The server ending a view on the frame stream before it closes. */
function applicationErrorFrame(): IServerMessage {
  return {
    kind: 'Error',
    matchId: MATCH_ID,
    ts: START_DATE,
    code: 'INTERNAL_ERROR',
    reason: 'campaign-application-replaced',
  } as IServerMessage;
}

describe('CampaignCoopRouteSurfaceConnected - the GM refreshes the saved record before its exact ACK', () => {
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
    jest.useRealTimers();
    cleanup();
    _resetCampaignSyncTransportsForTest();
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: realRefresh,
    });
    uninstallCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    jest.restoreAllMocks();
  });

  /** A loaded journal-native GM whose first view's baseline is ACKed. */
  async function arrange(beforeMount?: () => void): Promise<{
    readonly row: IFakeCampaignsRow;
    readonly connection: IBoundConnection;
    readonly refreshes: Promise<boolean>[];
    readonly unmount: () => void;
  }> {
    const row = installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const connection = installBoundTransport();
    const refreshes = captureRefreshes();
    beforeMount?.();
    mountSurface();
    await settle();
    await inject(connection, baselineOffer('v1', START_BALANCE));
    return { row, connection, refreshes, unmount: cleanup };
  }

  it('acknowledges a committed event only after the refreshed row is adopted and the fold reprojected', async () => {
    const { row, connection, refreshes } = await arrange();
    const readsBefore = requestsSince(row, 0, 'GET').length;

    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    await act(async () => {
      await Promise.all(refreshes);
    });

    expect({
      acks: connection.acks(),
      readsForBaseline: readsBefore,
      reads: requestsSince(row, readsBefore, 'GET').length,
      puts: requestsSince(row, 0, 'PUT').length,
      connects: connection.connects.length,
    }).toEqual({
      acks: [
        {
          receiptId: 'v1-r0',
          baseVersion: LOADED_VERSION,
          balance: START_BALANCE,
        },
        {
          receiptId: 'v1-r1',
          baseVersion: LOADED_VERSION + 1,
          balance: SPENT_BALANCE,
        },
      ],
      readsForBaseline: 1,
      reads: 1,
      puts: 0,
      connects: 1,
    });
  });

  it('puts the held fold back over a refreshed record that does not carry the commit', async () => {
    const { row, connection, refreshes } = await arrange();
    // Another writer moved the row; the commit itself went to the journal
    // only (snapshot authority), so the record the refresh adopts is behind.
    row.record = {
      ...row.record,
      version: row.record.version + 1,
      body: { ...row.record.body, name: 'Other Tab' },
    };

    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    await act(async () => {
      await Promise.all(refreshes);
    });

    expect(connection.acks()[1]).toEqual({
      receiptId: 'v1-r1',
      baseVersion: LOADED_VERSION + 1,
      balance: SPENT_BALANCE,
    });
    expect(useCampaignStore().getState().campaign?.name).toBe('Other Tab');
  });

  it('holds a successor behind a delayed predecessor, then sends one cumulative ACK', async () => {
    const { row, connection, refreshes } = await arrange();
    const hold = holdGetResponses();

    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    commitCoopCommand(row, { balance: SPENT_BALANCE, currentDate: NEXT_DAY });
    await inject(connection, linkedOffer('v1', 2, dayAdvancedFrame(2, 1)));
    const whileHeld = {
      acks: connection.acks().map((ack) => ack.receiptId),
      date: useCampaignStore().getState().campaign?.currentDate.toISOString(),
      refreshes: refreshes.length,
    };

    await act(async () => {
      hold.release();
      await refreshes[0];
    });
    await until(() => refreshes.length === 2);
    await act(async () => {
      await refreshes[1];
    });

    expect(whileHeld).toEqual({
      acks: ['v1-r0'],
      date: START_DATE,
      refreshes: 1,
    });
    expect(connection.acks()).toEqual([
      {
        receiptId: 'v1-r0',
        baseVersion: LOADED_VERSION,
        balance: START_BALANCE,
      },
      {
        receiptId: 'v1-r2',
        baseVersion: LOADED_VERSION + 2,
        balance: SPENT_BALANCE,
      },
    ]);
    expect(
      useCampaignStore().getState().campaign?.currentDate.toISOString(),
    ).toBe(NEXT_DAY);
  });

  it('lets a rename PUT already on the wire land before the refresh reads, and keeps its row', async () => {
    const { row, connection, refreshes } = await arrange();
    const beforeEdit = row.requests.length;
    const hold = holdPutResponses();
    const rename = await hostStartsRename('Renamed');

    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    const whilePutHeld = {
      reads: requestsSince(row, beforeEdit, 'GET').length,
      acks: connection.acks().map((ack) => ack.receiptId),
    };
    await act(async () => {
      hold.release();
      await rename.done;
      await refreshes[0];
    });

    expect(whilePutHeld).toEqual({ reads: 0, acks: ['v1-r0'] });
    expect(connection.acks()[1]).toEqual({
      receiptId: 'v1-r1',
      baseVersion: LOADED_VERSION + 2,
      balance: SPENT_BALANCE,
    });
    expect({
      puts: requestsSince(row, beforeEdit, 'PUT').map((put) => put.status),
      liveName: useCampaignStore().getState().campaign?.name,
      fence: useCampaignPersistenceStore.getState().sourceReplayFence,
      toasts: toastMessages(),
    }).toEqual({
      puts: [200],
      liveName: 'Renamed',
      fence: null,
      toasts: [],
    });
  });

  it('writes and sends nothing for an unmounted binding whose refresh was held', async () => {
    const { row, connection, refreshes, unmount } = await arrange();
    const hold = holdGetResponses();
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    const cachedKey = useCampaignStore().getState().cachedCampaignKey;
    // The transport outlives the surface (the entry panel shares it), so
    // the old binding must not end its view either.
    const transportErrors: unknown[] = [];
    connection.transports[0].onError((error) => transportErrors.push(error));

    unmount();
    let adopted: boolean | undefined;
    await act(async () => {
      hold.release();
      adopted = await refreshes[0];
    });

    expect(adopted).toBe(false);
    expect(transportErrors).toEqual([]);
    expect(connection.acks().map((ack) => ack.receiptId)).toEqual(['v1-r0']);
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(
      LOADED_VERSION,
    );
    expect(useCampaignStore().getState().cachedCampaignKey).toEqual(cachedKey);
  });

  it('rejoins when the socket closes while the refresh is held', async () => {
    const { row, connection, refreshes } = await arrange();
    const hold = holdGetResponses();
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );

    connection.sockets[0].close();
    await act(async () => {
      hold.release();
      await refreshes[0];
    });
    await until(() => connection.connects.length === 2);

    expect(connection.acks(0).map((ack) => ack.receiptId)).toEqual(['v1-r0']);
    expect(connection.connects).toHaveLength(2);
  });

  it('rejoins once when confirmApplied throws, and a held successor certifies nothing (CF13)', async () => {
    const { row, connection, refreshes } = await arrange(() =>
      throwOnConfirm('v1-r1'),
    );
    const hold = holdGetResponses();
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    commitCoopCommand(row, { balance: SPENT_BALANCE, currentDate: NEXT_DAY });
    await inject(connection, linkedOffer('v1', 2, dayAdvancedFrame(2, 1)));

    await act(async () => {
      hold.release();
      await refreshes[0];
    });
    await until(() => connection.connects.length === 2);
    await settle();
    await inject(connection, baselineOffer('v2', 420_000));
    await settle();

    expect({
      refreshes: refreshes.length,
      oldAcks: connection.acks(0).map((ack) => ack.receiptId),
      oldSocket: connection.sockets[0].readyState,
      connects: connection.connects.length,
      newAcks: connection.acks(1).map((ack) => ack.receiptId),
      balance: liveBalance(),
    }).toEqual({
      refreshes: 1,
      oldAcks: ['v1-r0'],
      oldSocket: 3,
      connects: 2,
      newAcks: ['v2-r0'],
      balance: 420_000,
    });
  });

  it('rejoins once on the transport close signal while idle and adopts the next view from EMPTY (CF12)', async () => {
    const { connection } = await arrange();
    const errors: string[] = [];
    connection.transports[0].onError((error) =>
      errors.push(error instanceof Error ? error.message : String(error)),
    );

    await act(async () => {
      connection.sockets[0].close();
    });
    await until(() => connection.connects.length === 2);
    await settle();
    await inject(connection, baselineOffer('v2', 420_000));
    await settle();

    expect(errors).toEqual([
      'Campaign application recovery required: socket-closed',
    ]);
    expect(connection.connects).toHaveLength(2);
    expect(connection.acks(0).map((ack) => ack.receiptId)).toEqual(['v1-r0']);
    expect(connection.acks(1).map((ack) => ack.receiptId)).toEqual(['v2-r0']);
    expect(liveBalance()).toBe(420_000);
  });

  it('writes nothing for the old binding when the close signal lands while its refresh is held (CF12)', async () => {
    const { row, connection, refreshes } = await arrange();
    const hold = holdGetResponses();
    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    const before = {
      baseVersion: useCampaignPersistenceStore.getState().baseVersion,
      fence: useCampaignPersistenceStore.getState().sourceReplayFence,
      cachedKey: useCampaignStore().getState().cachedCampaignKey,
    };

    await act(async () => {
      connection.sockets[0].close();
    });
    let adopted: boolean | undefined;
    await act(async () => {
      hold.release();
      adopted = await refreshes[0];
    });
    await until(() => connection.connects.length === 2);
    await settle();

    expect(adopted).toBe(false);
    expect({
      baseVersion: useCampaignPersistenceStore.getState().baseVersion,
      fence: useCampaignPersistenceStore.getState().sourceReplayFence,
      cachedKey: useCampaignStore().getState().cachedCampaignKey,
    }).toEqual(before);
    expect(before.baseVersion).toBe(LOADED_VERSION);
    expect(connection.acks(0).map((ack) => ack.receiptId)).toEqual(['v1-r0']);
    expect(connection.connects).toHaveLength(2);
  });

  it('reconnects once when an application error is followed by the socket close', async () => {
    const { connection } = await arrange();

    await inject(connection, applicationErrorFrame());
    await act(async () => {
      connection.sockets[0].close();
    });
    await until(() => connection.connects.length === 2);
    await settle();

    expect(connection.connects).toHaveLength(2);
    expect(connection.sockets[0].readyState).toBe(3);
  });

  it('folds a first committed event at sequence 0, adopts the refreshed row and reprojects before its exact ACK (m7)', async () => {
    const { row, connection, refreshes } = await arrange();
    // The row moved without the commit, so only a reprojection after the
    // adoption can leave the spend on the store when the ACK leaves.
    row.record = {
      ...row.record,
      version: row.record.version + 1,
      body: { ...row.record.body, name: 'Other Tab' },
    };

    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(0, SPENT_BALANCE)),
    );
    await act(async () => {
      await Promise.all(refreshes);
    });

    expect(refreshes).toHaveLength(1);
    expect(connection.acks()).toEqual([
      {
        receiptId: 'v1-r0',
        baseVersion: LOADED_VERSION,
        balance: START_BALANCE,
      },
      {
        receiptId: 'v1-r1',
        baseVersion: LOADED_VERSION + 1,
        balance: SPENT_BALANCE,
      },
    ]);
    expect(useCampaignStore().getState().campaign?.name).toBe('Other Tab');
    expect(connection.connects).toHaveLength(1);
  });

  /** A loaded GM over a bound transport, on fake timers from the mount on. */
  async function mountOnFakeTimers(): Promise<IBoundConnection> {
    installCampaignsRow(loadedRecord(hostCampaign()));
    await loadAs(hostCampaign());
    const connection = installBoundTransport();
    jest.useFakeTimers();
    mountSurface();
    await act(async () => {
      await Promise.resolve();
    });
    return connection;
  }

  async function elapse(ms: number): Promise<void> {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  }

  it('rejoins once when the socket closes before receipt mode and no campaign frame arrives within one confirmation window (CF-F3)', async () => {
    const connection = await mountOnFakeTimers();
    const errors: unknown[] = [];
    connection.transports[0].onError((error) => errors.push(error));

    await act(async () => {
      connection.sockets[0].close();
    });
    await elapse(APPLICATION_CONFIRMATION_TIMEOUT_MS - 1);
    const withinWindow = connection.connects.length;
    await elapse(1);
    const afterWindow = connection.connects.length;
    await act(async () => {
      connection.inject(baselineOffer('v2', 420_000));
      await Promise.resolve();
    });

    expect({
      signals: errors.length,
      withinWindow,
      afterWindow,
      newAcks: connection.acks(2).map((ack) => ack.receiptId),
    }).toEqual({
      // The drop itself; the transport's own retry opened socket 1.
      signals: 1,
      withinWindow: 1,
      afterWindow: 2,
      newAcks: ['v2-r0'],
    });
  });

  it('never rejoins on the quiet window once a legacy campaign frame has arrived (CF-F3)', async () => {
    const connection = await mountOnFakeTimers();

    await act(async () => {
      connection.inject(baselineFrame());
    });
    await elapse(2 * APPLICATION_CONFIRMATION_TIMEOUT_MS);

    expect(connection.connects).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
  });

  it('starts nothing from the quiet window once the binding is disposed (CF-F3)', async () => {
    const connection = await mountOnFakeTimers();
    const armed = jest.getTimerCount();

    cleanup();
    const afterDispose = jest.getTimerCount();
    await elapse(2 * APPLICATION_CONFIRMATION_TIMEOUT_MS);

    // The shared transport keeps its heartbeat; only the window is gone.
    expect(armed - afterDispose).toBe(1);

    expect(connection.connects).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
  });

  it('gives no receipt when the refresh cannot read, rejoins, and adopts the new view from EMPTY', async () => {
    const { row, connection, refreshes } = await arrange();
    const spy = globalThis.fetch as unknown as jest.Mock;
    const inner = spy.getMockImplementation() as (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => Promise<Response>;
    spy.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
      String(init?.method ?? 'GET').toUpperCase() === 'GET'
        ? Promise.resolve({ ok: false, status: 500 } as Response)
        : inner(input, init),
    );

    commitCoopCommand(row, { balance: SPENT_BALANCE });
    await inject(
      connection,
      linkedOffer('v1', 1, fundsChangedFrame(1, SPENT_BALANCE)),
    );
    await act(async () => {
      await refreshes[0];
    });
    await until(() => connection.connects.length === 2);
    await inject(connection, baselineOffer('v2', 420_000));

    expect(connection.acks(0).map((ack) => ack.receiptId)).toEqual(['v1-r0']);
    expect(connection.sockets[0].readyState).toBe(3);
    expect(connection.acks(1).map((ack) => ack.receiptId)).toEqual(['v2-r0']);
    expect(liveBalance()).toBe(420_000);
  });
});
