/**
 * A room's save that is still on its way when the page, which lost its answer,
 * has ended the room. The page's own actions, the save, create and match
 * routes, the socket binder, SQLite and signed tokens are real; only the
 * network is changed.
 */
import type { NextApiHandler } from 'next';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import { useStore } from 'zustand';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { bearerOf, mintIdentity } from '@/__tests__/api/holders.test-helpers';
import { mockCampaignSocket } from '@/components/campaign/coop/__tests__/coopSurfaceSocket.test-helpers';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import { CoopSessionControls } from '@/components/campaign/coop/CoopSessionControls';
import { CoopSessionEndedWatcher } from '@/components/campaign/coop/CoopSessionEndedWatcher';
import { toast } from '@/components/shared/Toast';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { _resetCampaignSyncTransportsForTest } from '@/lib/campaign/coop/campaignSyncTransport';
import { _resetEndedCoopSessionsForTest } from '@/lib/campaign/coop/coopSessionEnded';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import {
  MockWireSocket,
  quietLogger,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { CampaignAdoptionNotice } from '@/pages-modules/gameplay/campaigns/CampaignAdoptionNotice';
import campaignHandler from '@/pages/api/campaigns/[id]';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import createHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { protectIdentity } from '@/stores/__tests__/identity.test-helpers';
import { hostOpenCampaign } from '@/stores/campaign/coopSessionActions';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import { makeOutcome } from './roundTrip.test-helpers';

jest.mock('next/router', () => {
  const router = { push: jest.fn(async () => true) };
  return { useRouter: () => router };
});
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: jest.fn(),
}));

const MATCHES = '/api/multiplayer/matches';
const realFetch = global.fetch;
const realWebSocket = globalThis.WebSocket;
const page = () => useCampaignPersistenceStore.getState();
const host = () => hostOpenCampaign('password').then(() => 'hosted', String);
const ended = (matchId: string) => getCampaignHostRegistry().hasEnded(matchId);

type Send = () => Promise<Response>;

let gm: Awaited<ReturnType<typeof bearerOf>>;
let campaignId: string;
/** What happens to the save that names a new room, in the server's place. */
let attach: (save: Send) => Promise<Response>;
/** What the server does as soon as it has opened a room. */
let opened: () => Promise<unknown>;

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const handler = url.endsWith('/adopt')
    ? adoptHandler
    : url.startsWith('/api/campaigns/')
      ? campaignHandler
      : url === MATCHES
        ? createHandler
        : matchHandler;
  const { req, res } = createMocks({
    method: (init?.method ?? 'GET') as RequestMethod,
    query:
      url === MATCHES
        ? {}
        : {
            id: decodeURIComponent(
              url
                .replace(/\/adopt$/, '')
                .split('/')
                .pop()!,
            ),
          },
    headers: {
      host: 'test.local',
      ...Object.fromEntries(new Headers(init?.headers)),
    },
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await (handler as NextApiHandler)(req as never, res as never);
  const status = res._getStatusCode();
  const text = res._getData() as string;
  return {
    ok: status < 300,
    status,
    headers: new Headers(res._getHeaders() as Record<string, string>),
    json: async () => JSON.parse(text) as unknown,
  } as Response;
}

function stored(): SerializedCampaign {
  const read = readCampaign(campaignId);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

/** Saves the stored campaign with `change`, without a sign-in unless given. */
function save(
  change: Partial<SerializedCampaign['body']>,
  headers?: Record<string, string>,
): Promise<Response> {
  const record = stored();
  return serve(`/api/campaigns/${campaignId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      baseVersion: record.version,
      envelope: {
        ...record,
        version: record.version + 1,
        body: { ...record.body, ...change },
      },
    }),
  });
}

/** Ends a room as the page does when it could not put it on its campaign. */
const endUnused = (matchId: string) =>
  getCampaignHostRegistry().endUnusedSession(matchId);

/** The page hosts, loses the answer to the room's save and ends the room. */
async function loseAttachment(): Promise<{ matchId: string; arrive: Send }> {
  let arrive!: Send;
  let matchId = '';
  attach = async (send) => {
    arrive = send;
    matchId = getCampaignHostRegistry().liveEntryFor(campaignId)!.matchId;
    throw new TypeError('Failed to fetch');
  };
  expect(await host()).toMatch(/could not be saved with its new session/);
  expect(await ended(matchId)).toBe(true);
  // The page saves the campaign once before it opens a room.
  expect(stored().version).toBe(2);
  attach = (send) => send();
  return { matchId, arrive };
}

/** A stored room that no host has open, and that no campaign names. */
async function leaveRoomIdle(): Promise<string> {
  const { liveEntryFor, releaseUnattended } = getCampaignHostRegistry();
  let matchId = '';
  opened = async () => {
    matchId = liveEntryFor(campaignId)!.matchId;
    throw new TypeError('Failed to fetch');
  };
  expect(await host()).toContain('could not be opened for others');
  releaseUnattended(matchId);
  expect(liveEntryFor(campaignId)).toBeNull();
  expect(await ended(matchId)).toBe(false);
  return matchId;
}

/** Holds back the next answer of `method`, which is read before the wait. */
function holdAnswer<K extends string>(
  target: Record<K, (...args: never[]) => Promise<unknown>>,
  method: K,
) {
  const real = target[method];
  let release!: () => void;
  let read!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const wasRead = new Promise<void>((resolve) => (read = resolve));
  const spy = jest.spyOn(target as never, method as never) as jest.SpyInstance;
  spy.mockImplementationOnce(async (...args: never[]) => {
    const answer = await real(...args);
    read();
    await held;
    return answer;
  });
  return { release, wasRead };
}

/** Each way the server ends a room that no host has open. */
const ENDS: Record<string, (matchId: string) => Promise<unknown>> = {
  'the page that could not attach it': endUnused,
  'its host': (matchId) => getCampaignHostRegistry().endSession(matchId),
  'the next room of the campaign': () =>
    getCampaignHostRegistry()
      .reserveStart(campaignId, gm.playerId)
      .then((release) => release()),
};

/** The page's socket, joined to the server's real binder. */
function connect() {
  const client = mockCampaignSocket();
  const server = new MockWireSocket();
  const send = server.send.bind(server);
  server.send = (data) => {
    send(data);
    client.inject(JSON.parse(data));
  };
  server.on('close', () => {
    client.readyState = 3;
    client.onclose?.({});
  });
  client.send = (data) => server.inbound(data);
  client.close = () => server.close();
  void bindCampaignSyncConnection({
    socket: server,
    matchId: stored().body.coopSession!.matchId!,
    verifiedPlayerId: gm.playerId,
    grantChannel: null,
    logger: quietLogger,
  }).then(() => client.onopen?.({}));
  return client;
}

function Dashboard(): React.ReactElement {
  const campaign = useStore(campaignStore(), (state) => state.campaign);
  return (
    <>
      <CoopSessionEndedWatcher coopSession={campaign?.coopSession} />
      <CampaignCoopRouteSurfaceConnected
        campaign={campaign}
        routeId="dashboard"
      />
      <CoopSessionControls coopSession={campaign?.coopSession} />
    </>
  );
}

/** Opens the campaign in a new page: from the server, with this tab's sign-in. */
async function reopen(): Promise<void> {
  cleanup();
  page().reset();
  __resetCampaignPersistenceCoordinationForTests();
  resetCampaignStore();
  expect(await page().loadCampaign(campaignId)).toBe(true);
  render(<Dashboard />);
}

const session = () => campaignStore().getState().campaign?.coopSession;

describe('a save that names a room which has ended', () => {
  useTempCampaignDatabase('late-room-');

  beforeAll(async () => {
    gm = await bearerOf(await mintIdentity('GM'));
  });

  beforeEach(async () => {
    _resetDefaultMatchStore();
    _resetCampaignHostRegistry();
    _resetRateLimitBucketsForTests();
    _resetEndedCoopSessionsForTest();
    resetCampaignStore();
    __resetCampaignPersistenceCoordinationForTests();
    page().reset();
    useCampaignRosterStore.getState().reset();
    localStorage.clear();
    sessionStorage.clear();
    protectIdentity();
    jest.mocked(toast).mockClear();
    attach = (send) => send();
    opened = async () => undefined;
    global.fetch = (async (url: string, init?: RequestInit) => {
      const send = () => serve(url, init);
      const live = getCampaignHostRegistry().liveEntryFor(campaignId);
      if (init?.method === 'PUT' && live) return attach(send);
      const answer = await send();
      if (url === MATCHES) await opened();
      return answer;
    }) as typeof fetch;
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      writable: true,
      value: connect,
    });
    jest.mocked(mintCoopCredential).mockImplementation(async () => ({
      wireToken: gm.wire,
      token: decodeTokenFromWire(gm.wire)!,
      displayName: 'GM',
    }));
    campaignId = campaignStore().getState().createCampaign('Ours', 'mercenary');
    useCampaignRosterStore.getState().initRoster(campaignId);
    page().initializeCreatedCampaign(campaignId);
    expect((await page().saveCampaign()).status).toBe('saved');
  });

  afterEach(() => {
    cleanup();
    _resetCampaignSyncTransportsForTest();
    page().reset();
    resetCampaignStore();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    global.fetch = realFetch;
    globalThis.WebSocket = realWebSocket;
  });

  it('is refused when it arrives late, and the host reopens a solo campaign', async () => {
    const { arrive } = await loseAttachment();

    const answer = await arrive();
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({
      kind: 'refused',
      code: 'COOP_SESSION_ENDED',
    });
    expect(stored().version).toBe(2);
    expect(stored().body.coopSession).toBeUndefined();

    await reopen();
    expect(screen.getByTestId('host-coop-session-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('sign-in-coop-session-btn')).toBeNull();
    // A solo campaign is still anybody's to save here, and to host again.
    expect((await save({ name: 'Iron Wolves' })).status).toBe(200);
  });

  it('is refused while the next room opens, which the campaign then names', async () => {
    const { matchId, arrive } = await loseAttachment();
    const late: number[] = [];
    opened = async () => {
      late.push((await arrive()).status);
      // The host's own save of the old room, on the version stored now.
      const coopSession = createHostCoopSession('ABC234', matchId);
      const signedIn = { Authorization: `Bearer ${gm.wire}` };
      late.push((await save({ coopSession }, signedIn)).status);
    };

    expect(await host()).toBe('hosted');
    expect(late).toEqual([409, 403]);
    const next = getCampaignHostRegistry().liveEntryFor(campaignId)!.matchId;
    expect(next).not.toBe(matchId);
    expect(stored()).toMatchObject({
      version: 4,
      body: { coopSession: { mode: 'host', matchId: next } },
    });
  });

  it('is answered as an old save once the campaign has changed', async () => {
    const { arrive } = await loseAttachment();
    expect((await save({ name: 'Iron Wolves' })).status).toBe(200);

    const answer = await arrive();
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({
      kind: 'conflict',
      currentVersion: 3,
      current: { body: { name: 'Iron Wolves' } },
    });
    expect(stored().body.coopSession).toBeUndefined();
  });

  it('is stored where the campaign named that room before it ended', async () => {
    let again!: Send;
    attach = (send) => {
      again = send;
      return send();
    };
    expect(await host()).toBe('hosted');
    const matchId = session()!.matchId!;
    expect(await endUnused(matchId)).toBe('in-use');
    await getCampaignHostRegistry().endSession(matchId);

    // The same save once more is the answer it already had.
    const repeated = await again();
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ version: 3 });
    // Work goes on until the host's page takes the room off.
    expect((await save({ name: 'Iron Wolves' })).status).toBe(200);
    expect(stored().body.coopSession).toMatchObject({ matchId });
    expect((await save({ coopSession: undefined })).status).toBe(200);
    expect((await save({ coopSession: session() })).status).toBe(403);
    expect(stored().body.coopSession).toBeUndefined();
  });

  it('is refused when the room ends while the save waits for its turn', async () => {
    const matchId = await leaveRoomIdle();

    const registry = getCampaignHostRegistry();
    const waiting = jest.spyOn(registry, 'inTurnAfterHosts');
    let release!: () => void;
    const busy = registry.inTurn(
      campaignId,
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const coopSession = createHostCoopSession('ABC234', matchId);
    const saving = save({ coopSession });
    await waitFor(() => expect(waiting).toHaveBeenCalled());
    expect(await endUnused(matchId)).toBe('ended');
    release();
    await busy;

    expect((await saving).status).toBe(403);
    expect(stored().body.coopSession).toBeUndefined();
  });

  it.each(Object.keys(ENDS))(
    'is refused when %s ends the room after the save has asked about it',
    async (who) => {
      const matchId = await leaveRoomIdle();
      const question = holdAnswer(getCampaignHostRegistry(), 'hasEnded');
      const saving = save({
        coopSession: createHostCoopSession('ABC234', matchId),
      });
      await question.wasRead;
      await ENDS[who](matchId);
      expect(await ended(matchId)).toBe(true);
      question.release();

      const answer = await saving;
      expect(answer.status).toBe(403);
      expect(await answer.json()).toMatchObject({ code: 'COOP_SESSION_ENDED' });
      expect(stored().body.coopSession).toBeUndefined();
    },
  );

  it('keeps the room when it is stored while an unused end is looking', async () => {
    const matchId = await leaveRoomIdle();
    const look = holdAnswer(getDefaultMatchStore(), 'listMatches');
    const ending = endUnused(matchId);
    await look.wasRead;
    const coopSession = createHostCoopSession('ABC234', matchId);
    expect((await save({ coopSession })).status).toBe(200);
    look.release();

    expect(await ending).toBe('in-use');
    expect(await ended(matchId)).toBe(false);
    expect(stored().body.coopSession).toMatchObject({ matchId });
  });

  it('is refused while the end of its room is being written', async () => {
    const matchId = await leaveRoomIdle();
    const store = getDefaultMatchStore();
    const write = store.updateMatchMeta;
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    jest
      .spyOn(store, 'updateMatchMeta')
      .mockImplementationOnce((...change) => slow.then(() => write(...change)));
    const ending = endUnused(matchId);
    await waitFor(() => expect(store.updateMatchMeta).toHaveBeenCalled());

    const coopSession = createHostCoopSession('ABC234', matchId);
    expect((await save({ coopSession })).status).toBe(403);
    release();
    expect(await ending).toBe('ended');
    expect(stored().body.coopSession).toBeUndefined();
  });

  it('is refused after a restart of the server that ended its room', async () => {
    const matchId = await leaveRoomIdle();
    expect(readCampaignMigrationMarker(campaignId)).toMatchObject({
      kind: 'ok',
      marker: { state: 'journal' },
    });
    expect(await endUnused(matchId)).toBe('ended');
    _resetCampaignHostRegistry();

    const coopSession = createHostCoopSession('ABC234', matchId);
    expect((await save({ coopSession })).status).toBe(403);
    expect(stored().body.coopSession).toBeUndefined();
  });

  it('will not add an ended room to a first save either', async () => {
    const matchId = await leaveRoomIdle();
    const record = stored();
    expect(await endUnused(matchId)).toBe('ended');
    expect(deleteCampaign(campaignId).kind).toBe('ok');
    expect(readCampaign(campaignId).kind).toBe('not_found');
    const answer = await serve(`/api/campaigns/${campaignId}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseVersion: 0,
        envelope: {
          ...record,
          version: 1,
          body: {
            ...record.body,
            coopSession: createHostCoopSession('ABC234', matchId),
          },
        },
      }),
    });
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ code: 'COOP_SESSION_ENDED' });
    expect(readCampaign(campaignId).kind).toBe('not_found');
  });

  it('is stored after an end of its room failed', async () => {
    const matchId = await leaveRoomIdle();
    jest
      .spyOn(getDefaultMatchStore(), 'updateMatchMeta')
      .mockRejectedValueOnce(new Error('disk full'));
    await expect(endUnused(matchId)).rejects.toThrow('disk full');

    const coopSession = createHostCoopSession('ABC234', matchId);
    expect((await save({ coopSession })).status).toBe(200);
    expect(stored().body.coopSession).toMatchObject({ matchId });
  });

  describe('an old browser copy that names a co-op room', () => {
    const adopt = (record: SerializedCampaign) =>
      serve(`/api/campaigns/${campaignId}/adopt`, {
        method: 'POST',
        body: JSON.stringify({ envelope: record }),
      });

    /** Deletes the stored campaign. Returns a copy of it with `coopSession`. */
    function copyWith(
      coopSession: SerializedCampaign['body']['coopSession'],
    ): SerializedCampaign {
      const record = stored();
      expect(deleteCampaign(campaignId).kind).toBe('ok');
      return { ...record, body: { ...record.body, coopSession } };
    }

    it('is adopted only after its page has left the ended room', async () => {
      expect(await host()).toBe('hosted');
      const matchId = session()!.matchId!;
      const waiting = makeOutcome({
        matchId: 'waiting',
        contractId: 'contract',
        unitDeltas: [],
      });
      campaignStore().setState({ pendingBattleOutcomes: [waiting] });
      const copy = Object.entries({ ...localStorage });
      // Another browser ends the room and deletes the campaign.
      await getCampaignHostRegistry().endSession(matchId);
      const removed = await serve(`/api/campaigns/${campaignId}`, {
        method: 'DELETE',
      });
      expect(removed.status).toBe(204);
      _resetCampaignSyncTransportsForTest();
      page().reset();
      __resetCampaignPersistenceCoordinationForTests();
      resetCampaignStore();
      sessionStorage.clear();
      localStorage.clear();
      copy.forEach(([key, text]) => localStorage.setItem(key, String(text)));
      const before = campaignStore().getState();
      expect(before.rehydratedCampaignId).toBe(campaignId);
      expect(session()?.matchId).toBe(matchId);

      const notice = (onServer: boolean) => (
        <CampaignAdoptionNotice
          id={campaignId}
          offered={!onServer}
          listed={onServer}
          checking={false}
          onSettled={() => undefined}
        />
      );
      const { rerender } = render(notice(false));
      const button = () => screen.getByTestId(`campaign-adopt-${campaignId}`);
      fireEvent.click(button());
      expect(await screen.findByText('Co-op Session Ended')).toBeVisible();
      expect(screen.getByRole('status')).toHaveTextContent(
        "It ended for everyone. This campaign is now single-player, but not on the server yet. Clearing this browser's data would delete this copy.",
      );
      await waitFor(() => expect(button()).toBeEnabled());
      // The page keeps its copy, without the room, until the player asks again.
      expect(readCampaign(campaignId).kind).toBe('not_found');
      expect(campaignStore().getState().campaign).toEqual({
        ...before.campaign,
        coopSession: undefined,
        updatedAt: expect.any(String),
      });
      expect(campaignStore().getState().pendingBattleOutcomes).toEqual(
        before.pendingBattleOutcomes,
      );

      fireEvent.click(button());
      await waitFor(() => expect(readCampaign(campaignId).kind).toBe('ok'));
      await waitFor(() => expect(page().legacyUnadopted).toBe(false));
      expect(stored().body.coopSession).toBeUndefined();
      expect(stored().body.pendingBattleOutcomes).toHaveLength(1);
      await waitFor(() => expect(button()).toBeEnabled());
      rerender(notice(true));
      expect(screen.getByRole('status')).toHaveTextContent(
        'Saved to the ServerIts co-op session has ended, so it is now single-player.',
      );
    });

    describe('is saved from the list', () => {
      /** This browser alone has the campaign, reloaded, with its session. */
      async function onlyHere(coopSession = session()) {
        expect(deleteCampaign(campaignId).kind).toBe('ok');
        campaignStore().setState({
          campaign: { ...campaignStore().getState().campaign!, coopSession },
          rehydratedCampaignId: campaignId,
        });
        const settled = jest.fn();
        const notice = (onServer: boolean) => (
          <CampaignAdoptionNotice
            id={campaignId}
            offered={!onServer}
            listed={onServer}
            checking={false}
            onSettled={settled}
          />
        );
        const { rerender } = render(notice(false));
        fireEvent.click(screen.getByTestId(`campaign-adopt-${campaignId}`));
        await waitFor(() => expect(settled).toHaveBeenCalled());
        return () => rerender(notice(true));
      }

      it('with an open session, which goes on', async () => {
        const matchId = await leaveRoomIdle();
        const room = createHostCoopSession('ABC234', matchId);
        const list = await onlyHere(room);
        expect(stored().body.coopSession).toMatchObject({
          mode: 'host',
          matchId,
        });
        expect(await ended(matchId)).toBe(false);
        list();
        expect(screen.getByRole('status')).toHaveTextContent(
          /^Saved to the ServerIt keeps its co-op session\.Open$/,
        );
      });

      it('not while the session is running, which goes on too', async () => {
        expect(await host()).toBe('hosted');
        const { matchId } = session()!;
        const { liveEntryFor } = getCampaignHostRegistry();
        // The app cannot get here by deleting the campaign.
        const removed = await serve(`/api/campaigns/${campaignId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${gm.wire}` },
        });
        expect(removed.status).toBe(403);
        expect(readCampaign(campaignId).kind).toBe('ok');
        await onlyHere();
        expect(readCampaign(campaignId).kind).toBe('not_found');
        expect(liveEntryFor(campaignId)?.matchId).toBe(matchId);
        expect(await ended(matchId!)).toBe(false);
        // The copy still names it, and the save can be asked for again.
        expect(session()?.matchId).toBe(matchId);
        expect(screen.getByRole('status')).toHaveTextContent(
          /^Save Not Confirmed.*Use Save to Server again\./,
        );
      });

      it.each(['server', 'session'])(
        'not while the %s cannot be reached, and keeps the copy',
        async (what) => {
          const matchId = await leaveRoomIdle();
          const room = createHostCoopSession('ABC234', matchId);
          if (what === 'server')
            global.fetch = async () => {
              throw new TypeError('Failed to fetch');
            };
          else
            jest
              .spyOn(getDefaultMatchStore(), 'getMatchMeta')
              .mockRejectedValueOnce(new Error('disk I/O error'));
          await onlyHere(room);
          expect(readCampaign(campaignId).kind).toBe('not_found');
          expect(session()).toEqual(room);
          expect(screen.getByRole('status')).toHaveTextContent(
            what === 'server'
              ? /^Save Not ConfirmedMekStation did not answer\. Use Save to Server again\./
              : /^Save Not Confirmed.*Use Save to Server again\./,
          );
        },
      );

      it('not for a guest once the session has ended', async () => {
        const matchId = await leaveRoomIdle();
        expect(await endUnused(matchId)).toBe('ended');
        const joined = createGuestCoopSession(matchId, 'ABC234');
        await onlyHere(joined);
        expect(readCampaign(campaignId).kind).toBe('not_found');
        expect(session()).toEqual(joined);
        expect(screen.getByRole('alert')).toHaveTextContent(
          /^Not SavedThe co-op session you joined has ended\./,
        );
      });
    });

    describe('when something changes before the refusal arrives', () => {
      /** A reloaded browser copy named `mine`, whose room has ended. */
      async function endedCopy(visited: boolean) {
        expect(await host()).toBe('hosted');
        const matchId = session()!.matchId!;
        const record = stored();
        const copy = Object.entries({ ...localStorage });
        await getCampaignHostRegistry().endSession(matchId);
        expect(deleteCampaign(campaignId).kind).toBe('ok');
        _resetCampaignSyncTransportsForTest();
        page().reset();
        __resetCampaignPersistenceCoordinationForTests();
        resetCampaignStore();
        sessionStorage.clear();
        localStorage.clear();
        copy.forEach(([key, text]) => localStorage.setItem(key, String(text)));
        expect(campaignStore().getState().rehydratedCampaignId).toBe(
          campaignId,
        );
        if (visited) {
          expect(await page().loadCampaign(campaignId)).toBe(false);
          expect(page().legacyUnadopted).toBe(true);
        }
        campaignStore().setState({
          campaign: { ...campaignStore().getState().campaign!, name: 'Mine' },
        });
        return { matchId, record };
      }

      /** Runs `between` after the adoption's answer; returns after the press. */
      async function pressAdopt(
        between: (answer: Response) => Promise<unknown>,
      ) {
        const real = global.fetch;
        global.fetch = (async (url: string, init?: RequestInit) => {
          const answer = await real(url, init);
          if (String(url).endsWith('/adopt')) await between(answer);
          return answer;
        }) as typeof fetch;
        const settled = jest.fn();
        render(
          <CampaignAdoptionNotice
            id={campaignId}
            offered
            listed={false}
            checking={false}
            onSettled={settled}
          />,
        );
        fireEvent.click(screen.getByTestId(`campaign-adopt-${campaignId}`));
        await waitFor(() => expect(settled).toHaveBeenCalled());
      }

      it.each([false, true])(
        'keeps this copy when another browser adopts its own first (visited: %s)',
        async (visited) => {
          const { record } = await endedCopy(visited);
          await pressAdopt(async (answer) => {
            expect(answer.status).toBe(422);
            const body = {
              ...record.body,
              name: 'Other',
              coopSession: undefined,
            };
            expect((await adopt({ ...record, body })).status).toBe(201);
          });
          expect(stored().body.name).toBe('Other');
          expect(campaignStore().getState().campaign?.name).toBe('Mine');
        },
      );

      it.each([false, true])(
        'does not take another session off (visited: %s)',
        async (visited) => {
          await endedCopy(visited);
          await pressAdopt(async () => {
            campaignStore().setState({
              campaign: {
                ...campaignStore().getState().campaign!,
                coopSession: createHostCoopSession('NEW234', 'another'),
              },
            });
          });
          expect(session()?.matchId).toBe('another');
          expect(page().legacyUnadopted).toBe(visited);
          expect(screen.queryByText('Co-op Session Ended')).toBeNull();
        },
      );

      it('does not close a guest view opened in the same room during adoption', async () => {
        const { matchId } = await endedCopy(false);
        const guest = createGuestCoopSession(matchId, 'ABC234');
        await pressAdopt(async () => {
          campaignStore().setState({
            campaign: {
              ...campaignStore().getState().campaign!,
              coopSession: guest,
            },
          });
        });
        expect(session()).toEqual(guest);
        expect(page().legacyUnadopted).toBe(false);
        expect(screen.queryByText('Co-op Session Ended')).toBeNull();
        expect(readCampaign(campaignId).kind).toBe('not_found');
      });

      it.each([false, true])(
        'keeps an edit made meanwhile (visited: %s)',
        async (visited) => {
          await endedCopy(visited);
          await pressAdopt(async () => {
            void campaignStore().getState().updateCampaign({ name: 'Edited' });
          });
          expect(campaignStore().getState().campaign?.name).toBe('Edited');
          expect(session()).toBeUndefined();
          expect(readCampaign(campaignId).kind).toBe('not_found');
        },
      );
    });

    it('stores nothing when the room cannot be read, and is adopted once it can', async () => {
      const matchId = await leaveRoomIdle();
      const copy = copyWith(createHostCoopSession('ABC234', matchId));
      const read = jest
        .spyOn(getDefaultMatchStore(), 'getMatchMeta')
        .mockRejectedValueOnce(new Error('disk I/O error'));
      expect((await adopt(copy)).status).toBe(500);
      expect(read).toHaveBeenCalledTimes(1);
      expect(readCampaign(campaignId).kind).toBe('not_found');

      // Neither the campaign's turn nor the room is left held.
      expect((await adopt(copy)).status).toBe(201);
    });

    it.each(['host', 'guest'])(
      'is refused before anything of it is stored (%s)',
      async (mode) => {
        const matchId = await leaveRoomIdle();
        expect(await endUnused(matchId)).toBe('ended');
        const answer = await adopt(
          copyWith(
            mode === 'host'
              ? createHostCoopSession('ABC234', matchId)
              : createGuestCoopSession(matchId, 'ABC234'),
          ),
        );
        expect(answer.status).toBe(422);
        expect(await answer.json()).toMatchObject({
          kind: 'refused',
          code: 'COOP_SESSION_ENDED',
        });
        expect(readCampaign(campaignId).kind).toBe('not_found');
      },
    );

    it('is refused when the room ends after the adoption has asked about it', async () => {
      const matchId = await leaveRoomIdle();
      const copy = copyWith(createHostCoopSession('ABC234', matchId));
      const question = holdAnswer(getCampaignHostRegistry(), 'hasEnded');
      const adopting = adopt(copy);
      await question.wasRead;
      await getCampaignHostRegistry().endSession(matchId);
      question.release();

      expect((await adopting).status).toBe(422);
      expect(readCampaign(campaignId).kind).toBe('not_found');
    });

    it.each(['is still open', 'this server never had', 'has no id'])(
      'is adopted with a room that %s',
      async (room) => {
        const open = await leaveRoomIdle();
        const matchId = {
          'is still open': open,
          'this server never had': 'elsewhere',
        }[room];
        const coopSession = createHostCoopSession('ABC234', matchId);
        expect((await adopt(copyWith(coopSession))).status).toBe(201);
        expect(stored().body.coopSession).toEqual(
          JSON.parse(JSON.stringify(coopSession)),
        );
      },
    );
  });
});
