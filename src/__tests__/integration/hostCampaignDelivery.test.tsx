/**
 * The game master's campaign gets every committed change from the server over
 * a connection that loses frames, with or without a page that shows it. The
 * page, its transport and the server's socket binder are real; only the wire
 * between them is a fake that can drop frames.
 */

import { act, cleanup, render } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { mockCampaignSocket } from '@/components/campaign/coop/__tests__/coopSurfaceSocket.test-helpers';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import { heldCampaignHostFoldRevision } from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignHostConnection } from '@/lib/campaign/hooks/useHostConnection';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import {
  MockWireSocket,
  framesOf,
  quietLogger,
  registryForHost,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { RESYNC_SNAPSHOT_GAP } from '@/lib/multiplayer/server/CampaignSyncSession';
import { useMissionForces } from '@/pages-modules/gameplay/campaigns/useMissionForces';
import MissionLaunchPage from '@/pages/gameplay/campaigns/[id]/missions/[missionId]/launch';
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
import {
  HEARTBEAT_INTERVAL_MS,
  RECONNECT_MAX_MS,
} from '@/types/multiplayer/Protocol';

// The page's own runtime session is not the server these cases talk to.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => ({
  ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
  openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
  subscribeCoopPendingProposals: jest.fn(() => () => undefined),
}));

jest.mock('next/router', () => {
  const router = {
    isReady: true,
    query: { id: 'campaign-host-delivery', missionId: 'mission' },
    asPath:
      '/gameplay/campaigns/campaign-host-delivery/missions/mission/launch',
    push: jest.fn(),
  };
  return { useRouter: () => router };
});

const MATCH_ID = 'match-host-delivery';
const ROOM_CODE = 'ABC234';
const CAMPAIGN_ID = 'campaign-host-delivery';
const HOST_ID = 'host-player';
const START_BALANCE = 1_000_000;
const realWebSocket = globalThis.WebSocket;
const realRefresh =
  useCampaignPersistenceStore.getState().refreshAfterCommittedCommand;

let host: CampaignMatchHost;
let registry: ReturnType<typeof registryForHost>;
/** The server's end of each connection the page opened. */
let servers: MockWireSocket[];
/** Whether the wire loses this frame, on its way to the page or from it. */
let loses: (message: { kind: string }) => boolean;
/** Changes a frame on its way to the page. */
let rewrite: (message: IServerMessage) => IServerMessage;
let refresh: jest.Mock<Promise<boolean>, []>;
/** Who the server says is signed in on this browser. */
let signedIn: string;
let intents = 0;

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function spend(times = 1): Promise<void> {
  await act(async () => {
    for (let count = 0; count < times; count += 1) {
      intents += 1;
      const result = await host.applyHostIntent({
        kind: 'SpendFunds',
        campaignId: CAMPAIGN_ID,
        intentId: `spend-${intents}`,
        payload: { amount: 1_000, reason: 'Ammo' },
      });
      if (!result.ok) throw new Error(result.reason);
    }
  });
  await pass(0);
}

/** One spend whose event the page never gets. */
async function spendUnheard(): Promise<void> {
  loses = ({ kind }) => kind === 'CampaignEvent';
  await spend();
  loses = () => false;
}

function hostCampaign(): ICampaign {
  return {
    ...createCampaign('GM Campaign', 'mercenary', {
      startingFunds: START_BALANCE,
    }),
    id: CAMPAIGN_ID,
    coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
  };
}

const other = { ...createCampaign('Solo', 'mercenary'), id: 'solo' };

async function mountHost() {
  const page = render(
    <CampaignCoopRouteSurfaceConnected
      campaign={useCampaignStore().getState().campaign}
      routeId="dashboard"
    />,
  );
  await pass(0);
  return page;
}

const shown = () =>
  useCampaignStore().getState().campaign?.finances.balance.amount;
const told = () => host.getState().balance;
const eventsSent = () => framesOf(servers[0]!, 'CampaignEvent').length;
const joins = () =>
  servers.map((server) => (server as unknown as { join?: unknown }).join);

beforeEach(async () => {
  jest.useFakeTimers();
  servers = [];
  loses = () => false;
  rewrite = (message) => message;
  signedIn = HOST_ID;
  host = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    initialState: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: START_BALANCE,
    },
  });
  registry = registryForHost(host, MATCH_ID);
  await registry.get(MATCH_ID)!.syncSession.open(ROOM_CODE);
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: function Socket() {
      const client = mockCampaignSocket();
      const server = new MockWireSocket();
      servers.push(server);
      const send = server.send.bind(server);
      server.send = (data) => {
        send(data);
        const message = JSON.parse(data) as IServerMessage;
        if (!loses(message)) client.inject(rewrite(message));
      };
      server.on('close', () => {
        client.readyState = 3;
        client.onclose?.({});
      });
      client.send = (data) => {
        const message = JSON.parse(data) as { kind: string };
        if (message.kind === 'CampaignJoin')
          Object.assign(server, { join: message });
        if (!loses(message)) server.inbound(data);
      };
      client.close = () => server.close();
      void bindCampaignSyncConnection({
        socket: server,
        registry,
        matchId: MATCH_ID,
        verifiedPlayerId: signedIn,
        grantChannel: null,
        logger: quietLogger,
      }).then(() => client.onopen?.({}));
      return client;
    },
  });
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
  refresh = jest.fn(async () => true);
  useCampaignPersistenceStore.setState({
    refreshAfterCommittedCommand: refresh,
  });
  useCampaignStore().getState().switchCampaign(hostCampaign());
});

afterEach(() => {
  cleanup();
  uninstallCampaignPersistenceWiring();
  _resetCampaignSyncTransportsForTest();
  servers.forEach((server) => server.close());
  host.close();
  useCampaignPersistenceStore.setState({
    refreshAfterCommittedCommand: realRefresh,
  });
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  window.sessionStorage.clear();
  jest.useRealTimers();
  globalThis.WebSocket = realWebSocket;
});

it('gets a lost last event again without another change', async () => {
  await mountHost();
  await spend(3);
  await spendUnheard();
  expect(shown()).toBe(997_000);
  await pass(1_000);
  expect(shown()).toBe(996_000);
  expect(told()).toBe(996_000);
  expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(4);
  expect(servers).toHaveLength(1);
});

it('gets a lost opening baseline again', async () => {
  await spend(3);
  loses = ({ kind }) => kind === 'CampaignSnapshot';
  await mountHost();
  loses = () => false;
  expect(shown()).toBe(START_BALANCE);
  await pass(1_000);
  expect(shown()).toBe(told());
  expect(servers).toHaveLength(1);
});

it('gets a lost event while no page shows the campaign', async () => {
  const page = await mountHost();
  await spend(3);
  page.unmount();
  await spendUnheard();
  await pass(1_000);
  expect(shown()).toBe(996_000);
});

it('shows a change made while another page was open as soon as it returns', async () => {
  const page = await mountHost();
  await spend(3);
  page.unmount();
  await spend();
  await mountHost();
  expect(shown()).toBe(996_000);
  expect(servers).toHaveLength(1);
});

it('keeps the changes of a campaign while another one is open, and puts them only on their own', async () => {
  const page = await mountHost();
  await spend(3);
  const left = useCampaignStore().getState().campaign!;
  page.unmount();
  useCampaignStore().getState().switchCampaign(other);
  const untouched = shown();
  await spendUnheard();
  await pass(1_000);
  await spend();
  expect(shown()).toBe(untouched);
  // What the page shows of the campaign is what a save may claim.
  expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(3);
  useCampaignStore().getState().switchCampaign(left);
  await mountHost();
  expect(shown()).toBe(995_000);
  expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(5);
});

it.each([
  ['clean where the saved campaign has it already', true, false],
  ['unsaved where the saved campaign lacks it', false, true],
])(
  'leaves a change made while another campaign was open %s',
  async (_what, rowFollowsLog, dirty) => {
    rewrite = (message) =>
      message.kind === 'CampaignSnapshot'
        ? ({
            ...message,
            event: {
              ...message.event,
              payload: { ...(message.event.payload as object), rowFollowsLog },
            },
          } as IServerMessage)
        : message;
    const page = await mountHost();
    const left = useCampaignStore().getState().campaign!;
    page.unmount();
    useCampaignStore().getState().switchCampaign(other);
    await spend();
    useCampaignStore().getState().switchCampaign(left);
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.setState({
      campaignId: CAMPAIGN_ID,
      dirty: false,
    });
    await mountHost();
    expect(shown()).toBe(999_000);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(dirty);
  },
);

it('keeps the connection of one hosted campaign when another one opens', async () => {
  await mountHost();
  const socket = mockCampaignSocket();
  connectCampaignSyncTransport({
    matchId: 'match-second',
    expectedCampaignId: 'campaign-second',
    playerId: HOST_ID,
    role: 'host',
    wireToken: 'wire-token',
    socketFactory: () => socket,
  });
  socket.inject({
    kind: 'CampaignSnapshot',
    matchId: 'match-second',
    ts: '3025-01-01T00:00:00.000Z',
    viewId: 'first',
    event: {
      type: 'CampaignSnapshotPublished',
      sequence: -1,
      campaignId: 'campaign-second',
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: HOST_ID,
      scope: 'campaign',
      payload: {
        matchId: 'match-second',
        revision: 0,
        state: createEmptyCampaignState('campaign-second'),
      },
    },
  });
  await spend();
  expect(shown()).toBe(999_000);
});

it('installs a change once when its receipt is lost, and is sent no more of it', async () => {
  await mountHost();
  loses = ({ kind }) => kind === 'CampaignViewApplied';
  await spend();
  loses = () => false;
  expect(shown()).toBe(999_000);
  await pass(1_000);
  await spend();
  expect(shown()).toBe(998_000);
  await pass(60_000);
  expect(
    framesOf(servers[0]!, 'CampaignEvent').map((frame) => frame.event.sequence),
  ).toEqual([1, 1, 2]);
  // The page heard the first event once: one read of the saved campaign each.
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('sends a lost private event again to the game master alone', async () => {
  await mountHost();
  const guest = new MockWireSocket();
  await bindCampaignSyncConnection({
    socket: guest,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: 'guest',
    grantChannel: null,
    logger: quietLogger,
  });
  guest.inbound({
    kind: 'CampaignJoin',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    playerId: 'guest',
    // The claim of a role gives no rights: the verified seat does.
    role: 'host',
    roomCode: ROOM_CODE,
    guestViews: true,
  });
  await pass(0);
  const [baseline] = framesOf(guest, 'CampaignSnapshot');
  guest.inbound({
    kind: 'CampaignViewApplied',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    playerId: 'guest',
    campaignId: CAMPAIGN_ID,
    viewId: baseline!.viewId,
  });
  loses = ({ kind }) => kind === 'CampaignEvent';
  await act(async () => {
    await host._commitEventsForTests([
      {
        type: 'FundsChanged',
        campaignId: CAMPAIGN_ID,
        ts: '3025-01-01T00:00:00.000Z',
        authorPlayerId: HOST_ID,
        scope: 'gm',
        payload: { delta: 0, balance: 800_000, reason: 'PRIVATE FACT' },
      },
    ]);
  });
  loses = () => false;
  await pass(1_000);
  expect(shown()).toBe(800_000);
  await pass(5_000);
  expect(JSON.stringify(guest.sent)).not.toContain('PRIVATE FACT');
  guest.close();
});

it('takes a burst longer than the replay window without losing the connection', async () => {
  await mountHost();
  loses = ({ kind }) => kind === 'CampaignViewApplied';
  await spend(RESYNC_SNAPSHOT_GAP + 10);
  loses = () => false;
  await pass(1_000);
  expect(shown()).toBe(told());
  expect(servers).toHaveLength(1);
  expect(registry.get(MATCH_ID)!.syncSession.isPaused()).toBe(false);
});

it.each([
  ['the events after what it holds', 5, 'CampaignEvent'],
  ['a new baseline', RESYNC_SNAPSHOT_GAP + 1, 'CampaignSnapshot'],
] as const)(
  'gets %s when it reconnects without a page',
  async (_what, missed, kind) => {
    const page = await mountHost();
    await spend(3);
    page.unmount();
    await act(async () => servers[0]!.close());
    await spend(missed);
    await pass(RECONNECT_MAX_MS);
    expect(joins()[1]).toMatchObject({ lastSeq: 3 });
    expect(framesOf(servers[1]!, kind).length).toBeGreaterThan(0);
    expect(shown()).toBe(told());
  },
);

it('takes the state of the server after its history was restored to an earlier point', async () => {
  await mountHost();
  await spend(3);
  const restored = new CampaignMatchHost({
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    eventStore: new InMemoryCampaignEventStore(),
    initialState: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: 750_000,
    },
  });
  host = restored;
  registry = registryForHost(restored, MATCH_ID);
  await registry.get(MATCH_ID)!.syncSession.open(ROOM_CODE);
  await act(async () => servers[0]!.close());
  await pass(RECONNECT_MAX_MS);
  expect(shown()).toBe(750_000);
  expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(0);
  // Once for each of the three events, and once for the replaced history.
  expect(refresh).toHaveBeenCalledTimes(4);
  await spend();
  expect(shown()).toBe(749_000);
});

it('never confirms a baseline it cannot read, and rejoins for a new one', async () => {
  await spend(3);
  rewrite = (message) =>
    message.kind === 'CampaignSnapshot'
      ? ({
          ...message,
          event: { ...message.event, payload: { state: { balance: 'none' } } },
        } as unknown as IServerMessage)
      : message;
  await mountHost();
  // What follows waits behind it instead of being built on nothing.
  await spend();
  await pass(40_000);
  expect(shown()).toBe(START_BALANCE);
  expect(framesOf(servers[0]!, 'CampaignEvent')).toHaveLength(0);
  expect(servers[0]!.closes).toEqual([]);
  rewrite = (message) => message;
  await pass(40_000);
  expect(servers[0]!.closes).toEqual([
    { code: 1013, reason: 'campaign-resume-needed' },
  ]);
  expect(joins()[1]).not.toHaveProperty('lastSeq');
  expect(shown()).toBe(told());
});

it('keeps an unsaved change of the game master and installs the shared state after its save', async () => {
  await mountHost();
  await spend(3);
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
  await spendUnheard();
  await pass(1_000);
  expect(shown()).toBe(5);
  expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(3);
  // The connection holds it, so the server need not send it again.
  const sent = eventsSent();
  await pass(5_000);
  expect(eventsSent()).toBe(sent);
  act(() => useCampaignPersistenceStore.setState({ dirty: false }));
  await pass(0);
  expect(shown()).toBe(996_000);
});

describe('the saved campaign behind a change', () => {
  const beat = () => pass(HEARTBEAT_INTERVAL_MS);

  it('is read again when the read failed, while the changes go on', async () => {
    await mountHost();
    useCampaignPersistenceStore.setState({ campaignId: CAMPAIGN_ID });
    refresh.mockResolvedValue(false);
    await spend();
    await spend();
    expect(shown()).toBe(998_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    await beat();
    expect(refresh).toHaveBeenCalledTimes(3);
    refresh.mockRejectedValueOnce(new Error('offline'));
    await beat();
    expect(refresh).toHaveBeenCalledTimes(4);
    refresh.mockResolvedValue(true);
    await beat();
    expect(refresh).toHaveBeenCalledTimes(5);
    await beat();
    expect(refresh).toHaveBeenCalledTimes(5);
  });

  it('is not read over an edit made after the failed read', async () => {
    await mountHost();
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.setState({ campaignId: CAMPAIGN_ID });
    refresh.mockResolvedValue(false);
    await spend();
    act(() =>
      useCampaignStore().setState((state) => ({
        campaign: { ...state.campaign!, name: 'Renamed' },
      })),
    );
    await beat();
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => useCampaignPersistenceStore.setState({ dirty: false }));
    await beat();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

it('installs over the connection of a page without the co-op surface', async () => {
  function OtherPage(): null {
    useCampaignHostConnection(useCampaignStore().getState().campaign);
    return null;
  }
  await spend(2);
  const page = render(<OtherPage />);
  await pass(0);
  expect(shown()).toBe(998_000);
  await spendUnheard();
  await pass(1_000);
  expect(shown()).toBe(997_000);
  page.unmount();
  expect(getActiveCampaignSyncTransport(MATCH_ID)).toBeNull();
});

it('still takes the frames of a server that asks for no receipt', async () => {
  // An older server ignores the request of a game master.
  const inbound = MockWireSocket.prototype.inbound;
  const old = jest
    .spyOn(MockWireSocket.prototype, 'inbound')
    .mockImplementation(function (this: MockWireSocket, data) {
      const { guestViews: _ignored, ...message } = JSON.parse(data as string);
      inbound.call(this, message);
    });
  const page = await mountHost();
  await spend(3);
  page.unmount();
  await spend();
  await mountHost();
  expect(shown()).toBe(996_000);
  expect(
    framesOf(servers[0]!, 'CampaignEvent').some((frame) => 'viewId' in frame),
  ).toBe(false);
  old.mockRestore();
});

describe('a connection that the mission launch page opened', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });

  function LaunchPage(): null {
    const { campaign } = useCampaignStore().getState();
    useMissionForces(campaign, 'mission');
    return null;
  }

  async function openLaunchPage() {
    const page = render(<LaunchPage />);
    await pass(0);
    return page;
  }

  /** This browser has the sign-in only, so the server says who hosts. */
  function askServerWhoHosts() {
    window.localStorage.clear();
    let answer = (): void => undefined;
    globalThis.fetch = jest.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = () =>
            resolve({
              ok: true,
              json: async () => ({ meta: { hostPlayerId: HOST_ID } }),
            } as Response);
        }),
    );
    return async () => {
      await act(async () => answer());
      await pass(0);
    };
  }

  it('gets a lost event there, and the co-op page shows it at once', async () => {
    globalThis.fetch = jest.fn(
      async () =>
        ({ ok: false, status: 404, json: async () => ({}) }) as Response,
    );
    const page = render(<MissionLaunchPage />);
    await pass(0);
    expect(servers).toHaveLength(1);
    await spendUnheard();
    await pass(1_000);
    expect(shown()).toBe(999_000);
    page.unmount();
    await spendUnheard();
    await pass(1_000);
    await mountHost();
    expect(shown()).toBe(998_000);
    expect(heldCampaignHostFoldRevision(CAMPAIGN_ID)).toBe(2);
    expect(servers).toHaveLength(1);
  });

  it('leaves the change unsaved where only the game master saves the campaign', async () => {
    await openLaunchPage();
    installCampaignPersistenceWiring();
    useCampaignPersistenceStore.setState({
      campaignId: CAMPAIGN_ID,
      dirty: false,
    });
    await spend();
    expect(shown()).toBe(999_000);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('keeps an unsaved change of the game master until it is saved', async () => {
    await openLaunchPage();
    installCampaignPersistenceWiring();
    const store = useCampaignStore();
    const { campaign } = store.getState();
    act(() =>
      store.setState({
        campaign: {
          ...campaign!,
          finances: { ...campaign!.finances, balance: new Money(5) },
        },
      }),
    );
    useCampaignPersistenceStore.setState({ campaignId: CAMPAIGN_ID });
    await spend();
    expect(shown()).toBe(5);
    act(() => useCampaignPersistenceStore.setState({ dirty: false }));
    await pass(0);
    expect(shown()).toBe(999_000);
  });

  it('ends its mirror with the page and the connection', async () => {
    const page = await openLaunchPage();
    installCampaignPersistenceWiring();
    const store = useCampaignStore();
    const { campaign } = store.getState();
    act(() =>
      store.setState({
        campaign: {
          ...campaign!,
          finances: { ...campaign!.finances, balance: new Money(5) },
        },
      }),
    );
    useCampaignPersistenceStore.setState({ campaignId: CAMPAIGN_ID });
    await spend();
    page.unmount();
    act(() => getActiveCampaignSyncTransport(MATCH_ID)!.close());
    act(() => useCampaignPersistenceStore.setState({ dirty: false }));
    await pass(0);
    expect(shown()).toBe(5);
  });

  it('connects again for a lost event of a server that asks for no receipt', async () => {
    const inbound = MockWireSocket.prototype.inbound;
    jest
      .spyOn(MockWireSocket.prototype, 'inbound')
      .mockImplementation(function (this: MockWireSocket, data) {
        const { guestViews: _ignored, ...message } = JSON.parse(data as string);
        inbound.call(this, message);
      });
    await openLaunchPage();
    await spendUnheard();
    await spend();
    expect(shown()).toBe(998_000);
    expect(servers).toHaveLength(2);
  });

  it('continues what the co-op page held on the same connection', async () => {
    const page = await mountHost();
    await spend(3);
    page.unmount();
    const launch = await openLaunchPage();
    await spendUnheard();
    await pass(1_000);
    expect(shown()).toBe(996_000);
    launch.unmount();
    await spend();
    expect(shown()).toBe(995_000);
    expect(servers).toHaveLength(1);
  });

  it('catches up when the server says only later that this browser hosts', async () => {
    const confirmHost = askServerWhoHosts();
    // Its opening baseline alone has this, and nobody heard that one. A pick
    // that stands already brings no event after it.
    await spend();
    loses = ({ kind }) => kind === 'CampaignParticipation';
    await openLaunchPage();
    expect(shown()).toBe(START_BALANCE);
    await confirmHost();
    expect(shown()).toBe(999_000);
    await spendUnheard();
    await pass(1_000);
    expect(shown()).toBe(998_000);
    expect(servers).toHaveLength(2);
  });

  it('puts nothing on the campaign of another player whose record says host', async () => {
    signedIn = 'guest';
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: signedIn,
      wireToken: 'wire-token',
      displayName: 'Guest',
    });
    const confirmHost = askServerWhoHosts();
    await openLaunchPage();
    await confirmHost();
    await spend();
    expect(framesOf(servers[0]!, 'CampaignEvent')).toHaveLength(1);
    expect(shown()).toBe(START_BALANCE);
    expect(servers).toHaveLength(1);
  });
});
