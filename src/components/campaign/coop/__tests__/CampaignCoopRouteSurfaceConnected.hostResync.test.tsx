/**
 * The host's page catches up with the campaign server after its connection was
 * lost or its page was away. The server half is the real session, so it decides
 * what a returning host is sent; the page and its transport are real too.
 */

import { act, cleanup, render } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { QUIET_WINDOW_MS } from '@/components/campaign/coop/useCampaignQuietWatch';
import { heldCampaignHostFoldRevision } from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  _resetCampaignSyncTransportsForTest,
  connectStoredCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import { campaignEventWireFrame } from '@/lib/multiplayer/server/campaignEventWireFrame';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import {
  CampaignSyncSession,
  RESYNC_SNAPSHOT_GAP,
} from '@/lib/multiplayer/server/CampaignSyncSession';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';
import {
  mockCampaignSocket,
  type IMockCampaignSocket,
} from './coopSurfaceSocket.test-helpers';

// The page's own runtime session is not the server these cases talk to.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
  openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
  subscribeCoopPendingProposals: jest.fn(() => () => undefined),
}));

const MATCH_ID = 'match-host-resync';
const ROOM_CODE = 'ABC234';
const CAMPAIGN_ID = 'campaign-host-resync';
const HOST_ID = 'host-player';
const START_BALANCE = 1_000_000;
const START_DATE = '3025-01-01T00:00:00.000Z';

interface IServer {
  readonly host: CampaignMatchHost;
  readonly sockets: IMockCampaignSocket[];
  /** The `lastSeq` each join named. */
  readonly joins: (number | undefined)[];
  /** Replaces what the next join is sent. */
  rewrite?: (event: ICampaignEvent) => ICampaignEvent;
  /** The frames sent from here on never reach the browser. */
  dropping?: boolean;
  /** What the session made of each revision the page acknowledged. */
  readonly acknowledged: [number, string][];
}

/** Lets promises settle; the server half answers over several of them. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 60; tick += 1) await Promise.resolve();
  });
}

/** A campaign server behind the browser's WebSocket. */
async function startServer(): Promise<IServer> {
  const host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    initialState: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: START_BALANCE,
    },
  });
  const session = new CampaignSyncSession(host, { matchId: MATCH_ID });
  await session.open(ROOM_CODE);
  const server: IServer = { host, sockets: [], joins: [], acknowledged: [] };
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: function Socket() {
      const socket = mockCampaignSocket(MATCH_ID);
      const { send, close } = socket;
      let leave = (): void => undefined;
      socket.send = (data) => {
        send(data);
        const message = JSON.parse(data) as {
          kind: string;
          lastSeq?: number;
          revision: number;
        };
        if (message.kind === 'CampaignAck')
          server.acknowledged.push([
            message.revision,
            session.noteParticipantAcknowledged(HOST_ID, message.revision),
          ]);
        if (message.kind !== 'CampaignJoin') return;
        server.joins.push(message.lastSeq);
        void session
          .joinMember(
            (event) => {
              if (server.dropping) return;
              socket.inject(
                campaignEventWireFrame(
                  MATCH_ID,
                  server.rewrite?.(event) ?? event,
                ),
              );
            },
            HOST_ID,
            message.lastSeq,
          )
          .then(({ disconnect }) => {
            leave = disconnect;
          });
      };
      socket.close = () => {
        leave();
        close();
      };
      server.sockets.push(socket);
      queueMicrotask(() => socket.onopen?.({}));
      return socket;
    },
  });
  return server;
}

let intents = 0;
async function spend({ host }: IServer, times = 1): Promise<void> {
  await act(async () => {
    for (let count = 0; count < times; count += 1) {
      intents += 1;
      const result = await host.applyHostIntent({
        kind: 'SpendFunds',
        campaignId: CAMPAIGN_ID,
        intentId: `spend-${intents}`,
        payload: { amount: 1_000, reason: 'Ammo' },
      } as Parameters<CampaignMatchHost['applyHostIntent']>[0]);
      if (!result.ok) throw new Error(JSON.stringify(result));
    }
  });
  await settle();
}

async function advanceDay({ host }: IServer): Promise<void> {
  await act(async () => {
    intents += 1;
    const result = await host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: CAMPAIGN_ID,
      intentId: `day-${intents}`,
      payload: { days: 1 },
    } as Parameters<CampaignMatchHost['applyHostIntent']>[0]);
    if (!result.ok) throw new Error(JSON.stringify(result));
  });
  await settle();
}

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

async function mountHost() {
  const page = render(
    <CampaignCoopRouteSurfaceConnected
      campaign={useCampaignStore().getState().campaign}
      routeId="dashboard"
    />,
  );
  await settle();
  return page;
}

function latest({ sockets }: IServer): IMockCampaignSocket {
  return sockets[sockets.length - 1]!;
}

/** The connection drops, `during` happens, and the transport comes back. */
async function away(
  server: IServer,
  during: () => Promise<void>,
): Promise<void> {
  await act(async () => latest(server).close());
  await during();
  await act(async () => {
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
  });
  await settle();
}

const shown = () => {
  const campaign = useCampaignStore().getState().campaign;
  return {
    balance: campaign?.finances.balance.amount,
    date: campaign?.currentDate.toISOString(),
  };
};
const told = ({ host }: IServer) => {
  const { balance, day } = host.getState();
  return {
    balance,
    date: new Date(Date.parse(START_DATE) + day * 86_400_000).toISOString(),
  };
};

const realWebSocket = globalThis.WebSocket;

describe('the host page after it lost the campaign stream', () => {
  const realRefresh =
    useCampaignPersistenceStore.getState().refreshAfterCommittedCommand;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    resetCampaignStore();
    useCampaignPersistenceStore.getState().reset();
    window.sessionStorage.clear();
    rememberHostedCoopMatch(MATCH_ID, HOST_ID);
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: HOST_ID,
      wireToken: 'wire-token',
      displayName: 'GM',
    });
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: jest.fn(async () => true),
    });
    useCampaignStore().getState().switchCampaign(hostCampaign());
  });

  afterEach(() => {
    cleanup();
    uninstallCampaignPersistenceWiring();
    _resetCampaignSyncTransportsForTest();
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: realRefresh,
    });
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    jest.useRealTimers();
    globalThis.WebSocket = realWebSocket;
  });

  it('installs the opening baseline, whatever revision the log is at', async () => {
    const server = await startServer();
    await spend(server, 14);
    await mountHost();
    expect(server.joins).toEqual([undefined]);
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(14);
  });

  it('gets the missing events after a small gap', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 14);
    await away(server, () => spend(server, RESYNC_SNAPSHOT_GAP));
    expect(server.joins).toEqual([undefined, 14]);
    expect(shown()).toEqual(told(server));
  });

  it('installs the baseline that answers a large gap, and the events after it', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 14);
    await away(server, async () => {
      await spend(server, RESYNC_SNAPSHOT_GAP + 9);
      await advanceDay(server);
    });

    expect(server.joins).toEqual([undefined, 14]);
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(74);

    await advanceDay(server);
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(75);
  });

  it('ignores a frame older than the baseline it holds', async () => {
    const server = await startServer();
    await spend(server, 14);
    await mountHost();
    const held = shown();
    const old = await server.host.getEventLog().getCampaignEvents(3);
    await act(async () => {
      latest(server).inject(campaignEventWireFrame(MATCH_ID, old[0]!));
    });
    expect(shown()).toEqual(held);
    // The host's next save names this revision: it must not go back.
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(14);
  });

  it('comes back from another page to the baseline that arrived meanwhile', async () => {
    const server = await startServer();
    const page = await mountHost();
    await spend(server, 14);
    page.unmount();
    await away(server, () => spend(server, RESYNC_SNAPSHOT_GAP + 10));

    await mountHost();
    await act(async () => {
      jest.advanceTimersByTime(QUIET_WINDOW_MS);
    });
    await settle();
    expect(shown()).toEqual(told(server));
    await advanceDay(server);
    expect(shown()).toEqual(told(server));
  });

  it('never folds a later event onto nothing when it comes back from another page', async () => {
    const server = await startServer();
    const page = await mountHost();
    await spend(server, 2);
    page.unmount();
    await spend(server);

    await mountHost();
    await advanceDay(server);
    // A day alone carries no balance, so a fold of only that would say zero.
    expect(shown()).toEqual(told(server));
    expect(server.sockets).toHaveLength(2);
  });

  it('gets a baseline of its own when another page opened the connection', async () => {
    const server = await startServer();
    await spend(server, 2);
    connectStoredCampaignSyncTransport({
      expectedCampaignId: CAMPAIGN_ID,
      matchId: MATCH_ID,
      role: 'host',
      roomCode: ROOM_CODE,
    });
    await settle();

    await mountHost();
    await advanceDay(server);
    expect(shown()).toEqual(told(server));
    expect(server.sockets).toHaveLength(2);
  });

  it('asks again for a baseline it could not install', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 14);
    server.rewrite = (event) =>
      ({
        ...event,
        payload: { ...event.payload, state: { balance: 'none' } },
      }) as unknown as ICampaignEvent;
    await away(server, () => spend(server, RESYNC_SNAPSHOT_GAP + 10));
    server.rewrite = undefined;
    await away(server, async () => undefined);

    // No revision, so a full baseline: the page lacks what 74 would claim.
    expect(server.joins).toEqual([undefined, 14, undefined]);
    expect(shown()).toEqual(told(server));
  });

  it('takes a baseline at once when the unsaved change is not one it writes', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 14);
    installCampaignPersistenceWiring();
    act(() => {
      useCampaignStore().setState((state) => ({
        campaign: { ...state.campaign!, name: 'Renamed' },
      }));
    });
    await away(server, () => spend(server, RESYNC_SNAPSHOT_GAP + 10));
    expect(shown()).toEqual(told(server));
    expect(useCampaignStore().getState().campaign?.name).toBe('Renamed');
  });

  it('keeps an unsaved change of the host when a baseline arrives', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 14);
    installCampaignPersistenceWiring();
    const store = useCampaignStore();
    const { campaign } = store.getState();
    act(() => {
      store.setState({
        campaign: {
          ...campaign!,
          finances: { ...campaign!.finances, balance: new Money(5) },
        },
      });
    });
    useCampaignPersistenceStore.setState({ campaignId: CAMPAIGN_ID });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);

    await act(async () => latest(server).close());
    await spend(server, RESYNC_SNAPSHOT_GAP + 10);
    // Its autosave has not gone out yet when the baseline arrives.
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await settle();
    expect(server.joins).toEqual([undefined, 14]);

    expect(shown().balance).toBe(5);
    // The save of that change holds the log through 14, not through 74.
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(14);

    act(() => useCampaignPersistenceStore.setState({ dirty: false }));
    await settle();
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(74);
    // The baseline says the saved row lacks it (2.3.61), so it is still owed.
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('names what it installed, not a last event that never arrived, when it rejoins', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 3);
    server.dropping = true;
    await spend(server);
    server.dropping = false;
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(3);
    await away(server, async () => undefined);
    expect(server.joins).toEqual([undefined, 3]);
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(4);
  });

  it('never builds the next event on one that did not arrive', async () => {
    const server = await startServer();
    await mountHost();
    await spend(server, 3);
    server.dropping = true;
    await spend(server);
    server.dropping = false;
    // A day carries no balance: folded onto 3 it would hide the lost spend.
    await advanceDay(server);
    expect(shown()).toEqual(told(server));
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(5);
    expect(server.joins).toEqual([undefined, undefined]);
  });

  it('gets the event it lost when it comes back from another page', async () => {
    const server = await startServer();
    const page = await mountHost();
    await spend(server, 3);
    server.dropping = true;
    await spend(server);
    server.dropping = false;
    page.unmount();
    await mountHost();
    await advanceDay(server);
    expect(shown()).toEqual(told(server));
  });

  it('acknowledges by number what it does not hold yet, and nobody counts it', async () => {
    const server = await startServer();
    const page = await mountHost();
    await spend(server, 2);
    page.unmount();
    // The transport hears this one; no page installs it.
    await spend(server);
    expect(server.acknowledged).toEqual([
      [1, 'unknown-participant'],
      [2, 'unknown-participant'],
      [3, 'unknown-participant'],
    ]);
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(2);
    await away(server, async () => undefined);
    // Not 3: a full baseline.
    expect(server.joins).toEqual([undefined, undefined]);
    await mountHost();
    await advanceDay(server);
    expect(shown()).toEqual(told(server));
  });
});
