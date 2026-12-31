/**
 * The host's browser shows a committed co-op change without a reload: it takes
 * the same frame stream and projection as a guest, with the all-scopes grant.
 */

import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type {
  CampaignSyncFrameHandler,
  ICampaignSyncTransport,
  IConnectStoredCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { QUIET_WINDOW_MS } from '@/components/campaign/coop/useCampaignQuietWatch';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useMissionForces } from '@/pages-modules/gameplay/campaigns/useMissionForces';
import { leaveEndedCoopSession } from '@/stores/campaign/coopSessionActions';
import { bindGuestCampaignViews } from '@/stores/campaign/guestCampaignView';
import { useGuestRecordDue } from '@/stores/campaign/guestRecordDue';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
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
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

import { CampaignCoopRouteSurfaceConnected } from '../CampaignCoopRouteSurfaceConnected';
import {
  mockCampaignSocket,
  type IMockCampaignSocket,
} from './coopSurfaceSocket.test-helpers';

// Only the connect factory is faked: every other transport export (the
// frame decoders the surface folds through) stays real, so these rows
// exercise the production parse path.
jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return { ...actual, connectStoredCampaignSyncTransport: jest.fn() };
});

// The host effect opens a real runtime session (CampaignMatchHost +
// CampaignSyncSession). These rows are about the VIEW side, so the
// session is stubbed to keep them on the frame-stream-to-store path.
jest.mock('@/lib/campaign/coop/coopRuntimeSession', () => {
  const actual = jest.requireActual('@/lib/campaign/coop/coopRuntimeSession');
  return {
    ...actual,
    openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
    subscribeCoopPendingProposals: jest.fn(() => () => undefined),
  };
});

const connectMock = connectStoredCampaignSyncTransport as unknown as jest.Mock<
  ICampaignSyncTransport | null,
  [IConnectStoredCampaignSyncOptions]
>;

const MATCH_ID = 'match-host-fold';
const ROOM_CODE = 'ABC234';
const CAMPAIGN_ID = 'campaign-host-fold';
const START_BALANCE = 1_000_000;

interface IFakeSocket {
  readonly emit: (message: IServerMessage) => void;
  /** Every connect call the surface made, in order. */
  readonly connects: IConnectStoredCampaignSyncOptions[];
}

/**
 * Install a transport whose frames the test drives by hand, recording
 * each connect call so the reconnect cursor (H2) is observable.
 */
function installTransport(role: 'host' | 'guest'): IFakeSocket {
  const handlers = new Set<CampaignSyncFrameHandler>();
  const connects: IConnectStoredCampaignSyncOptions[] = [];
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
  connectMock.mockImplementation((input) => {
    connects.push(input);
    return transport;
  });
  return {
    emit: (message) => {
      handlers.forEach((handler) => handler(message));
    },
    connects,
  };
}

function hostCampaign(): ICampaign {
  return {
    ...createCampaign('GM Campaign', 'mercenary', {
      startingFunds: START_BALANCE,
    }),
    id: CAMPAIGN_ID,
    campaignStartDate: new Date('3025-01-01T00:00:00.000Z'),
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
  };
}

function guestCampaign(): ICampaign {
  return {
    ...hostCampaign(),
    coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
  };
}

/** A committed `FundsChanged` — the shape an approved spend broadcasts. */
function fundsChangedFrame(sequence: number, balance: number): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    event: {
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host-player',
      type: 'FundsChanged',
      scope: 'campaign',
      payload: { delta: balance - START_BALANCE, reason: 'Ammo', balance },
    },
  } as IServerMessage;
}

/** A committed `CampaignDayAdvanced`. */
function dayAdvancedFrame(sequence: number, newDay: number): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    event: {
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host-player',
      type: 'CampaignDayAdvanced',
      scope: 'campaign',
      payload: { previousDay: newDay - 1, newDay },
    },
  } as IServerMessage;
}

/**
 * The baseline a (re)joining connection is hydrated with — the frame
 * `CampaignSyncSession.buildBaselineEvent` always sends the GM, carrying
 * whatever committed while that GM was away. It is stamped
 * `sequence: -1` and names the real head in `payload.revision`.
 */
function baselineFrame(
  revision: number,
  state: ICampaignAuthoritativeState,
): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    event: {
      sequence: -1,
      campaignId: CAMPAIGN_ID,
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host-player',
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: { matchId: MATCH_ID, revision, state },
    },
  } as IServerMessage;
}

function storedBalance(): number | undefined {
  const campaign = useCampaignStore().getState().campaign;
  const balance = campaign?.finances.balance as unknown;
  return typeof balance === 'object' && balance !== null && 'amount' in balance
    ? (balance as { amount: number }).amount
    : undefined;
}

function storedDate(): string | undefined {
  return useCampaignStore().getState().campaign?.currentDate.toISOString();
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

// This browser hosts the session, as one that started it does.
beforeEach(() => rememberHostedCoopMatch(MATCH_ID, 'host-player'));

describe('CampaignCoopRouteSurfaceConnected — host view folds its own stream', () => {
  beforeEach(() => {
    connectMock.mockReset();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: 'host-player',
      wireToken: 'wire-token',
      displayName: 'GM',
    });
  });

  afterEach(() => {
    cleanup();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  it('advances the host campaign store when its own approved proposal commits', async () => {
    const host = hostCampaign();
    useCampaignStore().getState().switchCampaign(host);
    const socket = installTransport('host');

    render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();

    await act(async () => {
      socket.emit(fundsChangedFrame(0, 950_000));
    });

    expect(storedBalance()).toBe(950_000);
  });

  it('advances the host campaign date when its own day advance commits', async () => {
    const host = hostCampaign();
    useCampaignStore().getState().switchCampaign(host);
    const socket = installTransport('host');

    render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();

    await act(async () => {
      socket.emit(dayAdvancedFrame(0, 3));
    });

    expect(storedDate()).toBe('3025-01-04T00:00:00.000Z');
  });

  it('backfills the host view from the baseline a reconnect hydrates with', async () => {
    const host = hostCampaign();
    useCampaignStore().getState().switchCampaign(host);
    const first = installTransport('host');

    const mounted = render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();
    await act(async () => {
      first.emit(fundsChangedFrame(0, 900_000));
    });
    mounted.unmount();

    // Committed while the GM's socket was down. The reconnect is
    // hydrated with the baseline carrying it, then the live tail.
    const missed: ICampaignAuthoritativeState = {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      day: 5,
      balance: 640_000,
    };
    const second = installTransport('host');
    render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();
    await act(async () => {
      second.emit(baselineFrame(4, missed));
      second.emit(fundsChangedFrame(5, 600_000));
    });

    expect(storedBalance()).toBe(600_000);
    expect(storedDate()).toBe('3025-01-06T00:00:00.000Z');
  });

  it('projects the same store state for the host and the guest from identical frames', async () => {
    const frames = [
      baselineFrame(0, createEmptyCampaignState(CAMPAIGN_ID)),
      fundsChangedFrame(1, 820_000),
      dayAdvancedFrame(2, 4),
    ];

    const host = hostCampaign();
    useCampaignStore().getState().switchCampaign(host);
    const hostSocket = installTransport('host');
    const hostMount = render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();
    await act(async () => {
      frames.forEach(hostSocket.emit);
    });
    const hostBalance = storedBalance();
    const hostDate = storedDate();
    hostMount.unmount();

    resetCampaignStore();
    useCampaignMirrorStore.getState().reset();
    const guest = guestCampaign();
    useCampaignStore().getState().switchCampaign(guest);
    const guestSocket = installTransport('guest');
    render(
      <CampaignCoopRouteSurfaceConnected
        campaign={guest}
        routeId="dashboard"
      />,
    );
    await flush();
    await act(async () => {
      frames.forEach(guestSocket.emit);
    });

    expect(hostBalance).toBe(820_000);
    expect(hostBalance).toBe(storedBalance());
    expect(hostDate).toBe(storedDate());
  });

  it('shows a guest the pay and the pilot experience of a recorded battle', async () => {
    const guest = guestCampaign();
    useCampaignStore().getState().switchCampaign(guest);
    const pilot = { pilotId: 'pilot-ada', xp: 1, campaignXpEarned: 4 };
    useCampaignRosterStore.setState({
      campaignId: CAMPAIGN_ID,
      pilots: [pilot] as never,
    });
    const socket = installTransport('guest');
    render(
      <CampaignCoopRouteSurfaceConnected
        campaign={guest}
        routeId="dashboard"
      />,
    );
    await flush();
    const persistence = useCampaignPersistenceStore.getState();
    const loadCampaign = jest
      .spyOn(persistence, 'loadCampaign')
      .mockResolvedValue(true);
    const paid = {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: START_BALANCE + 60_000,
    };
    const result = {
      ...fundsChangedFrame(2, 0),
      event: {
        sequence: 2,
        campaignId: CAMPAIGN_ID,
        ts: '3025-01-01T00:00:00.000Z',
        authorPlayerId: 'system',
        type: 'BattleResultRecorded',
        scope: 'campaign',
        payload: {
          battleId: 'battle-1',
          contractPay: 60_000,
          pilots: [{ pilotId: 'pilot-ada', xp: 6, campaignXpEarned: 9 }],
        },
      },
    } as IServerMessage;
    await act(async () => {
      [baselineFrame(1, paid), result, result].forEach(socket.emit);
    });

    expect(storedBalance()).toBe(START_BALANCE + 60_000);
    expect(useCampaignRosterStore.getState().pilots).toEqual([
      { ...pilot, xp: 6, campaignXpEarned: 9 },
    ]);
    // Wounds, damage and a correction are only in the saved record.
    expect(loadCampaign).toHaveBeenCalledWith(
      CAMPAIGN_ID,
      expect.any(AbortSignal),
    );
    loadCampaign.mockRestore();
  });

  it('keeps standing metadata the ledger cannot carry when it folds', async () => {
    const host: ICampaign = {
      ...hostCampaign(),
      factionStandings: {
        'faction-a': {
          factionId: 'faction-a',
          regard: 12,
          level: FactionStandingLevel.LEVEL_5,
          accoladeLevel: 2,
          censureLevel: 1,
          history: [
            {
              date: new Date('3025-01-01T00:00:00.000Z'),
              delta: 12,
              reason: 'Contract success',
              previousRegard: 0,
              newRegard: 12,
              previousLevel: FactionStandingLevel.LEVEL_4,
              newLevel: FactionStandingLevel.LEVEL_5,
            },
          ],
        },
      },
    };
    useCampaignStore().getState().switchCampaign(host);
    const socket = installTransport('host');

    render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();
    await act(async () => {
      socket.emit(
        baselineFrame(0, {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance: START_BALANCE,
          factionStanding: { 'faction-a': 30 },
        }),
      );
    });

    const standing =
      useCampaignStore().getState().campaign?.factionStandings['faction-a'];
    expect(standing?.regard).toBe(30);
    expect(standing?.level).toBe(FactionStandingLevel.LEVEL_6);
    expect(standing?.accoladeLevel).toBe(2);
    expect(standing?.censureLevel).toBe(1);
    expect(standing?.history).toHaveLength(1);
  });

  it('starts every host binding from an empty fold, so a reconnect adopts the baseline it is hydrated with', async () => {
    const host = hostCampaign();
    useCampaignStore().getState().switchCampaign(host);
    const socket = installTransport('host');

    const mounted = render(
      <CampaignCoopRouteSurfaceConnected campaign={host} routeId="dashboard" />,
    );
    await flush();
    // The first connect holds nothing, exactly like the guest's.
    expect(socket.connects).toHaveLength(1);
    expect(socket.connects[0]?.lastSeq).toBe(-1);

    await act(async () => {
      socket.emit(fundsChangedFrame(7, 700_000));
    });

    // A rotated invite re-runs the connect effect on a live surface. The
    // new binding holds nothing (P2CF2 closes the reconnect-at-zero
    // residual), so it quotes no cursor and adopts its hydration baseline
    // at 0 instead of refusing it against the cursor the old one reached.
    mounted.rerender(
      <CampaignCoopRouteSurfaceConnected
        campaign={{
          ...host,
          coopSession: createHostCoopSession('ZZZ999', MATCH_ID),
        }}
        routeId="dashboard"
      />,
    );
    await flush();
    await act(async () => {
      socket.emit(
        baselineFrame(9, {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance: 640_000,
        }),
      );
    });

    expect(socket.connects).toHaveLength(2);
    expect(socket.connects[1]?.lastSeq).toBe(-1);
    expect(storedBalance()).toBe(640_000);
  });

  it('leaves a single-player campaign alone', async () => {
    const solo = {
      ...createCampaign('Solo', 'mercenary', { startingFunds: START_BALANCE }),
      id: 'campaign-solo',
    };
    useCampaignStore().getState().switchCampaign(solo);
    installTransport('host');

    render(
      <CampaignCoopRouteSurfaceConnected campaign={solo} routeId="dashboard" />,
    );
    await flush();

    expect(connectMock).not.toHaveBeenCalled();
    expect(storedBalance()).toBe(START_BALANCE);
  });
});

/** A guest proposal the GM review surface lists with an Approve control. */
function proposalFrame(): IServerMessage {
  return {
    kind: 'CampaignProposal',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    playerId: 'guest-player',
    proposal: {
      proposalId: 'p-day',
      campaignId: CAMPAIGN_ID,
      proposingPlayerId: 'guest-player',
      ts: '3025-01-01T00:00:00.000Z',
      intent: {
        kind: 'AdvanceDay',
        campaignId: CAMPAIGN_ID,
        intentId: 'intent-p-day',
        payload: { days: 1 },
      },
    },
  } as IServerMessage;
}

function errorFrame(
  code: string,
  reason?: string,
  recoveryAction?: string,
): IServerMessage {
  return {
    kind: 'Error',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:01.000Z',
    code,
    ...(reason === undefined ? {} : { reason }),
    ...(recoveryAction === undefined ? {} : { recoveryAction }),
  } as IServerMessage;
}

// --- The quiet window over a real bound transport ---

interface IBoundConnection {
  readonly sockets: IMockCampaignSocket[];
  readonly transports: ICampaignSyncTransport[];
  readonly connects: IConnectStoredCampaignSyncOptions[];
  /** Delivers a frame on the newest socket. */
  readonly inject: (message: unknown) => void;
}

/**
 * Every connect the surface makes gets a REAL transport bound to
 * `expectedCampaignId` over a mock socket.
 */
function installBoundTransport(
  role: 'host' | 'guest',
  expectedCampaignId: string | null = CAMPAIGN_ID,
): IBoundConnection {
  const sockets: IMockCampaignSocket[] = [];
  const transports: ICampaignSyncTransport[] = [];
  const connects: IConnectStoredCampaignSyncOptions[] = [];
  connectMock.mockImplementation((input) => {
    connects.push(input);
    const transport = connectCampaignSyncTransport({
      expectedCampaignId:
        input.matchId === 'match-host-fold-other'
          ? 'campaign-host-fold-other'
          : (expectedCampaignId ?? undefined),
      matchId: input.matchId ?? MATCH_ID,
      role,
      playerId: role === 'host' ? 'host-player' : 'guest-player',
      wireToken: 'wire-token',
      roomCode: input.roomCode,
      lastSeq: input.lastSeq,
      socketFactory: () => {
        const socket = mockCampaignSocket(MATCH_ID);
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
  };
}

function launchFact(sequence: number): ICampaignEvent {
  return {
    type: 'CampaignMissionLaunched',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '3025-01-01T00:00:00.000Z',
    authorPlayerId: 'host-player',
    scope: 'campaign',
    payload: {
      missionId: `mission-${sequence}`,
      missionMatchId: `tactical-${sequence}`,
      acceptedHead: {
        branchId: 'main',
        revision: sequence,
        effectiveGeneration: 1,
      },
      deployingPlayerIds: ['host-player'],
    },
  } as ICampaignEvent;
}

/** A join baseline at sequence -1. */
function joinBaselineFrame(balance: number): IServerMessage {
  return {
    kind: 'CampaignSnapshot',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    event: {
      sequence: -1,
      campaignId: CAMPAIGN_ID,
      ts: '3025-01-01T00:00:00.000Z',
      authorPlayerId: 'host-player',
      type: 'CampaignSnapshotPublished',
      scope: 'campaign',
      payload: {
        matchId: MATCH_ID,
        state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance },
      },
    },
  } as IServerMessage;
}

/** One committed event's frame. */
function eventFrame(event: ICampaignEvent): IServerMessage {
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '3025-01-01T00:00:00.000Z',
    event,
  } as IServerMessage;
}

function fundsEvent(sequence: number, balance: number): ICampaignEvent {
  return (fundsChangedFrame(sequence, balance) as { event: ICampaignEvent })
    .event;
}

async function inject(
  connection: IBoundConnection,
  ...frames: unknown[]
): Promise<void> {
  await act(async () => {
    frames.forEach(connection.inject);
  });
}

describe('CampaignCoopRouteSurfaceConnected - a guest on a bound transport', () => {
  beforeEach(() => {
    connectMock.mockReset();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: 'guest-player',
      wireToken: 'wire-token',
      displayName: 'Guest',
    });
    useCampaignStore().getState().switchCampaign(guestCampaign());
  });

  afterEach(() => {
    useGuestRecordDue.setState(null, true);
    cleanup();
    _resetCampaignSyncTransportsForTest();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  async function mountGuest(
    expectedCampaignId: string | null = CAMPAIGN_ID,
  ): Promise<IBoundConnection> {
    const connection = installBoundTransport('guest', expectedCampaignId);
    render(
      <CampaignCoopRouteSurfaceConnected
        campaign={guestCampaign()}
        routeId="dashboard"
      />,
    );
    await flush();
    return connection;
  }

  it('HP caps a quiet guest seat at initial plus two sockets, closes them and shows the status', async () => {
    jest.useFakeTimers();
    try {
      const connection = await mountGuest();
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          jest.advanceTimersByTime(QUIET_WINDOW_MS);
        });
        await flush();
      }
      expect(connection.sockets).toHaveLength(3);
      expect(connection.sockets.every((s) => s.readyState === 3)).toBe(true);
      const status = screen.getByText(
        'Campaign sync could not connect. Reload this campaign to try again.',
      );
      expect(status).toHaveAttribute('role', 'status');
      expect(status).toHaveAttribute('aria-live', 'polite');
    } finally {
      jest.useRealTimers();
    }
  });

  function receipts(connection: IBoundConnection) {
    return connection.sockets[0].sent
      .map((raw) => JSON.parse(raw) as Record<string, unknown>)
      .filter((message) => message.kind === 'CampaignViewApplied')
      .map((message) => message.viewId);
  }

  it('installs the guest handler when mission forces open the connection before any dashboard', async () => {
    const connection = installBoundTransport('guest');
    const campaign = guestCampaign();
    const { unmount } = renderHook(() => useMissionForces(campaign, 'mission'));
    unmount();
    await inject(connection, {
      ...joinBaselineFrame(825_000),
      viewId: 'mission',
    });
    expect(receipts(connection)).toEqual(['mission']);
    expect(storedBalance()).toBe(825_000);
  });

  it('releases the previous guest seat only when a different campaign accepts this guest', async () => {
    const old = mockCampaignSocket();
    const previous = connectCampaignSyncTransport({
      expectedCampaignId: 'previous-campaign',
      matchId: 'previous-match',
      role: 'guest',
      playerId: 'guest-player',
      wireToken: 'wire-token',
      socketFactory: () => old,
    });
    old.onopen?.({});
    const initial = baselineFrame(
      3,
      createEmptyCampaignState('previous-campaign'),
    ) as { event: ICampaignEvent<'CampaignSnapshotPublished'> };
    old.inject({
      ...initial,
      kind: 'CampaignSnapshot',
      matchId: 'previous-match',
      event: {
        ...initial.event,
        campaignId: 'previous-campaign',
        payload: { ...initial.event.payload, matchId: 'previous-match' },
      },
    });
    const next = await mountGuest();
    expect(getActiveCampaignSyncTransport('previous-match')).toBe(previous);
    expect(old.readyState).toBe(1);
    await inject(next, { ...joinBaselineFrame(825_000), viewId: 'accepted' });
    expect(getActiveCampaignSyncTransport('previous-match')).toBeNull();
    expect(old.readyState).toBe(3);
    expect(receipts(next)).toEqual(['accepted']);
  });

  it('confirms only the installed guest campaign and retries a failed read without repeating a successful one', async () => {
    const connection = await mountGuest();
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    const read = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    try {
      const wake = {
        kind: 'CampaignForcesChanged',
        matchId: MATCH_ID,
        ts: '3025-01-01T00:00:00.000Z',
        viewId: 'wake',
      };
      await inject(connection, wake);
      expect(receipts(connection)).toEqual([]);
      await inject(connection, wake);
      expect(receipts(connection)).toEqual(['wake']);
      await inject(connection, wake);
      expect(read).toHaveBeenCalledTimes(2);
      expect(receipts(connection)).toEqual(['wake', 'wake']);
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign });
    }
  });

  it('still owes the saved read after the record page unmounts during a failed refresh', async () => {
    const connection = await mountGuest();
    await inject(connection, {
      ...joinBaselineFrame(810_000),
      viewId: 'opening',
    });
    const stop = bindGuestCampaignViews(connection.transports[0], true);
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    const read = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    try {
      const event = { ...fundsChangedFrame(1, 720_000), viewId: 'saved' };
      await inject(connection, event);
      expect(receipts(connection)).toEqual(['opening']);
      stop();
      cleanup();
      await inject(connection, event);
      expect(read).toHaveBeenCalledTimes(2);
      expect(receipts(connection)).toEqual(['opening', 'saved']);
      expect(storedBalance()).toBe(720_000);
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign });
    }
  });

  it('confirms a projected guest balance but refuses a different snapshot at the same revision', async () => {
    const connection = await mountGuest();
    await inject(connection, {
      ...joinBaselineFrame(800_000),
      viewId: 'opening',
    });
    await inject(connection, {
      ...fundsChangedFrame(1, 900_000),
      viewId: 'spend',
    });
    const conflicting = baselineFrame(1, {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: 1,
    });
    await inject(connection, { ...conflicting, viewId: 'conflict' });
    expect(storedBalance()).toBe(900_000);
    expect(receipts(connection)).toEqual(['opening', 'spend']);
  });

  it('keeps a resumed guest connected when a record refresh is the only view needed', async () => {
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    jest.useFakeTimers();
    useCampaignPersistenceStore.setState({
      loadCampaign: jest.fn().mockResolvedValue(true),
    });
    try {
      const connection = await mountGuest();
      await inject(connection, {
        kind: 'CampaignForcesChanged',
        ts: '3025-01-01T00:00:00.000Z',
        matchId: MATCH_ID,
        viewId: 'resume',
      });
      expect(receipts(connection)).toEqual(['resume']);
      await act(async () => {
        jest.advanceTimersByTime(QUIET_WINDOW_MS);
      });
      expect(connection.sockets).toHaveLength(1);
      expect(connection.sockets[0].readyState).toBe(1);
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign });
      jest.useRealTimers();
    }
  });

  it('withholds the receipt for a committed record checkpoint until a failed saved-only change is read again', async () => {
    const connection = await mountGuest();
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    const read = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    try {
      const event = (
        baselineFrame(3, createEmptyCampaignState(CAMPAIGN_ID)) as {
          event: ICampaignEvent;
        }
      ).event;
      const checkpoint = {
        kind: 'CampaignSnapshot',
        ts: event.ts,
        matchId: MATCH_ID,
        event: { ...event, sequence: 3 },
        viewId: 'checkpoint',
      };
      await inject(connection, checkpoint);
      expect(receipts(connection)).toEqual([]);
      await inject(connection, checkpoint);
      expect(read).toHaveBeenCalledTimes(2);
      expect(receipts(connection)).toEqual(['checkpoint']);
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign });
    }
  });

  it('continues applying between routes, resumes a large gap at the actual baseline and leaves a different campaign alone', async () => {
    const connection = await mountGuest();
    await inject(connection, {
      ...baselineFrame(14, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        balance: 810_000,
      }),
      viewId: 'initial',
    });
    cleanup();
    await inject(connection, {
      ...baselineFrame(74, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        balance: 740_000,
      }),
      viewId: 'large-gap',
    });
    expect(useCampaignMirrorStore.getState().lastSequence).toBe(74);
    expect(storedBalance()).toBe(740_000);
    expect(receipts(connection)).toEqual(['initial', 'large-gap']);
    useCampaignStore()
      .getState()
      .switchCampaign({ ...hostCampaign(), id: 'other-campaign' });
    await inject(connection, {
      ...fundsChangedFrame(75, 1),
      viewId: 'still-owed',
    });
    expect(storedBalance()).toBe(START_BALANCE);
    expect(useCampaignMirrorStore.getState().campaign?.balance).toBe(1);
    expect(connection.transports[0].lastSeq()).toBe(75);
    expect(receipts(connection)).toEqual([
      'initial',
      'large-gap',
      'still-owed',
    ]);
  });

  it('defers a hidden record read, never loading it over a different foreground campaign', async () => {
    const connection = await mountGuest();
    await inject(connection, {
      ...joinBaselineFrame(820_000),
      viewId: 'opening',
    });
    cleanup();
    useCampaignStore()
      .getState()
      .switchCampaign({ ...hostCampaign(), id: 'own' });
    const loadCampaign = useCampaignPersistenceStore.getState().loadCampaign;
    const read = jest.fn().mockResolvedValue(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    try {
      const wake = {
        kind: 'CampaignForcesChanged',
        ts: '3025-01-01T00:00:00.000Z',
        matchId: MATCH_ID,
        viewId: 'wake',
      };
      await inject(connection, wake);
      const ticket = useGuestRecordDue.getState();
      expect(ticket).toEqual({ campaignId: CAMPAIGN_ID, matchId: MATCH_ID });
      await inject(connection, wake);
      expect(useGuestRecordDue.getState()).toBe(ticket);
      expect(receipts(connection)).toEqual(['opening', 'wake', 'wake']);
      expect(read).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().campaign?.id).toBe('own');
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign });
    }
  });

  it('installs a verified opening in its own hidden mirror while another campaign with unsaved edits is on screen', async () => {
    const connection = await mountGuest();
    cleanup();
    useCampaignStore()
      .getState()
      .switchCampaign({ ...hostCampaign(), id: 'own' });
    const own = useCampaignStore().getState().campaign;
    const { loadCampaign, dirty } = useCampaignPersistenceStore.getState();
    const read = jest.fn().mockResolvedValue(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read, dirty: true });
    try {
      await inject(connection, {
        ...joinBaselineFrame(825_000),
        viewId: 'opening',
      });
      await inject(connection, {
        ...fundsChangedFrame(1, 720_000),
        viewId: 'spend',
      });
      expect(receipts(connection)).toEqual(['opening', 'spend']);
      expect(useCampaignMirrorStore.getState()).toMatchObject({
        campaign: { campaignId: CAMPAIGN_ID, balance: 720_000 },
        localPeerId: 'guest-player',
      });
      expect(useGuestRecordDue.getState()).toEqual({
        campaignId: CAMPAIGN_ID,
        matchId: MATCH_ID,
      });
      expect(read).not.toHaveBeenCalled();
      expect(useCampaignStore().getState().campaign).toBe(own);
      expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    } finally {
      useCampaignPersistenceStore.setState({ loadCampaign, dirty });
    }
  });

  it('leaves an ended session without taking the mirror of another guest campaign along', async () => {
    const connection = await mountGuest();
    await inject(connection, { ...joinBaselineFrame(825_000), viewId: 'a' });
    cleanup();
    useCampaignStore()
      .getState()
      .switchCampaign({
        ...guestCampaign(),
        id: 'ended',
        coopSession: createGuestCoopSession('ended-match', ROOM_CODE),
      });
    await leaveEndedCoopSession('ended-match');
    await inject(connection, { ...fundsChangedFrame(1, 720_000), viewId: 'b' });
    expect(receipts(connection)).toEqual(['a', 'b']);
    useCampaignStore().getState().switchCampaign(guestCampaign());
    await leaveEndedCoopSession(MATCH_ID);
    expect(useCampaignMirrorStore.getState().campaign).toBeNull();
  });

  it('starts no hidden mirror from a checkpoint that did not open the connection', async () => {
    const connection = await mountGuest();
    cleanup();
    useCampaignStore()
      .getState()
      .switchCampaign({ ...hostCampaign(), id: 'own' });
    const opening = joinBaselineFrame(825_000) as { event: ICampaignEvent };
    await inject(connection, {
      ...opening,
      event: { ...opening.event, sequence: 5 },
      viewId: 'checkpoint',
    });
    expect(receipts(connection)).toEqual([]);
    expect(useCampaignMirrorStore.getState().campaign).toBeNull();
  });

  it('never shows the mirror of one guest campaign as the state of another on screen', async () => {
    const connection = await mountGuest();
    await inject(connection, { ...joinBaselineFrame(825_000), viewId: 'a' });
    const upToDate = 'Up to date with the campaign owner.';
    expect(document.body.textContent).toContain(upToDate);
    cleanup();
    const shown = {
      ...guestCampaign(),
      id: 'other-guest',
      coopSession: createGuestCoopSession('other-match', ROOM_CODE),
    };
    useCampaignStore().getState().switchCampaign(shown);
    render(
      <CampaignCoopRouteSurfaceConnected
        campaign={shown}
        routeId="dashboard"
      />,
    );
    await flush();
    expect(document.body.textContent).not.toContain(upToDate);
  });

  it('adopts the actual revision of an untagged opening snapshot from an older server', async () => {
    const connection = await mountGuest();
    await inject(
      connection,
      baselineFrame(74, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        balance: 740_000,
      }),
    );
    await inject(connection, fundsChangedFrame(72, 1));
    expect(storedBalance()).toBe(740_000);
    expect(useCampaignMirrorStore.getState().lastSequence).toBe(74);
  });

  it.each([5, 0])(
    'adopts a verified fresh opening at revision %i over divergent state at 5, never a later conflicting baseline',
    async (revision) => {
      const mirror = useCampaignMirrorStore.getState();
      mirror.beginMirror(
        { hostPeerId: 'host-player', guestPeerId: 'guest-player' },
        'guest-player',
      );
      mirror.applySnapshot(
        (
          baselineFrame(5, createEmptyCampaignState(CAMPAIGN_ID)) as {
            event: ICampaignEvent;
          }
        ).event,
      );
      const connection = await mountGuest();
      const baseline = (balance: number, viewId: string) => ({
        ...baselineFrame(revision, {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance,
        }),
        kind: 'CampaignSnapshot',
        viewId,
      });
      const { loadCampaign } = useCampaignPersistenceStore.getState();
      // Offers, repairs and salvage of the replaced history are only in the record.
      const read = jest
        .fn()
        .mockResolvedValueOnce(false)
        .mockResolvedValue(true);
      useCampaignPersistenceStore.setState({ loadCampaign: read });
      try {
        await inject(connection, baseline(820_000, 'verified-join'));
        expect(receipts(connection)).toEqual([]);
        await inject(connection, baseline(820_000, 'verified-join'));
        expect(read).toHaveBeenCalledTimes(2);
        expect(receipts(connection)).toEqual(['verified-join']);
        await inject(connection, baseline(1, 'not-a-join'));
        expect(receipts(connection)).toEqual(['verified-join']);
        expect(storedBalance()).toBe(820_000);
        expect(useCampaignMirrorStore.getState().lastSequence).toBe(revision);
      } finally {
        useCampaignPersistenceStore.setState({ loadCampaign });
      }
    },
  );

  it('keeps legacy traffic on an unbound transport: folded, numeric observation ACK', async () => {
    const connection = await mountGuest(null);

    await inject(
      connection,
      baselineFrame(0, createEmptyCampaignState(CAMPAIGN_ID)),
      fundsChangedFrame(1, 900_000),
    );

    const acks = connection.sockets[0].sent
      .map((raw) => JSON.parse(raw) as Record<string, unknown>)
      .filter((frame) => frame.kind === 'CampaignAck');
    expect(storedBalance()).toBe(900_000);
    expect(
      acks.map((frame) => ({
        revision: frame.revision,
        receipt: 'appliedView' in frame,
      })),
    ).toEqual([
      { revision: 0, receipt: false },
      { revision: 1, receipt: false },
    ]);
    expect(connection.connects).toHaveLength(1);
  });
});

describe('CampaignCoopRouteSurfaceConnected - a GM on its live bound transport (P2CG1G1)', () => {
  const realRefresh =
    useCampaignPersistenceStore.getState().refreshAfterCommittedCommand;
  const OTHER_MATCH_ID = 'match-host-fold-other';
  const OTHER_CAMPAIGN_ID = 'campaign-host-fold-other';
  let refresh: jest.Mock<Promise<boolean>, []>;
  beforeEach(() => {
    connectMock.mockReset();
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
    for (const matchId of [MATCH_ID, OTHER_MATCH_ID]) {
      storeCoopCampaignToken({
        matchId,
        playerId: 'host-player',
        wireToken: 'wire-token',
        displayName: 'GM',
      });
    }
    useCampaignStore().getState().switchCampaign(hostCampaign());
    refresh = jest.fn(async () => true);
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: refresh,
    });
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    _resetCampaignSyncTransportsForTest();
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: realRefresh,
    });
    useCampaignMirrorStore.getState().reset();
    resetCampaignStore();
    window.sessionStorage.clear();
  });

  /**
   * Bound real transports over mock sockets that, like the real stored
   * connect, hand back the live registered transport for the match instead
   * of opening another socket.
   */
  function installReusedBoundTransport(): IBoundConnection {
    const connection = installBoundTransport('host');
    const open = connectMock.getMockImplementation();
    if (!open) throw new Error('no bound transport');
    connectMock.mockImplementation((input) => {
      const live = getActiveCampaignSyncTransport(input.matchId);
      if (live) {
        connection.connects.push(input);
        return live;
      }
      return open(input);
    });
    return connection;
  }

  async function mountHost(campaign: ICampaign = hostCampaign()) {
    return render(
      <CampaignCoopRouteSurfaceConnected
        campaign={campaign}
        routeId="dashboard"
      />,
    );
  }

  async function settled(): Promise<void> {
    await act(async () => {
      for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    });
  }

  it('HP caps quiet replacement sockets at initial plus two, closes exhausted socket and renders status', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    await mountHost();
    await settled();
    // One persistent live region, present and empty before exhaustion.
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    for (let i = 0; i < 5; i++) {
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(3);
    expect(connection.sockets.every((s) => s.readyState === 3)).toBe(true);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent(
      'Campaign sync could not connect. Reload this campaign to try again.',
    );
  });
  it('HP heartbeat and rebind do not replenish retry budget; route reload explicitly resets it', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const first = await mountHost();
    await settled();
    for (let i = 0; i < 3; i++) {
      await inject(connection, {
        kind: 'Heartbeat',
        matchId: MATCH_ID,
        ts: '3025-01-01T00:00:00.000Z',
      });
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(3);
    first.unmount();
    await mountHost();
    await settled();
    for (let i = 0; i < 3; i++) {
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(6);
  });

  it('HP identity switch starts a fresh mounted-seat episode; stale sockets cannot revive exhausted episode', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const mounted = await mountHost();
    await settled();
    for (let i = 0; i < 3; i++) {
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(3);
    const stale = connection.sockets[0];
    await act(async () => {
      stale.inject(
        errorFrame('INTERNAL_ERROR', 'campaign-session-unavailable'),
      );
    });
    await settled();
    expect(connection.sockets).toHaveLength(3);
    const other = {
      ...hostCampaign(),
      id: OTHER_CAMPAIGN_ID,
      coopSession: createHostCoopSession(ROOM_CODE, OTHER_MATCH_ID),
    };
    rememberHostedCoopMatch(OTHER_MATCH_ID, 'host-player');
    useCampaignStore().getState().switchCampaign(other);
    mounted.rerender(
      <CampaignCoopRouteSurfaceConnected
        campaign={other}
        routeId="dashboard"
      />,
    );
    await settled();
    expect(
      screen.queryByText(
        'Campaign sync could not connect. Reload this campaign to try again.',
      ),
    ).toBeNull();
    expect(connection.sockets).toHaveLength(4);
    for (let i = 0; i < 3; i++) {
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(6);
  });
  it('HP dispose cancels the quiet timer and ignores late dead callbacks', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const mounted = await mountHost();
    await settled();
    mounted.unmount();
    await elapse(4 * QUIET_WINDOW_MS);
    connection.sockets[0].inject(
      errorFrame('INTERNAL_ERROR', 'campaign-session-unavailable'),
    );
    await settled();
    expect(connection.sockets).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
  });
  it('HP a rotated seat on the same campaign and match starts its own episode', async () => {
    const connection = installReusedBoundTransport();
    const reused = connectMock.getMockImplementation();
    if (!reused) throw new Error('no reused transport');
    let seat: string | null = null;
    // The stored token rotated: the replacement transport carries the new seat.
    connectMock.mockImplementation((input) => {
      const transport = reused(input);
      if (transport && seat !== null && transport.playerId !== seat)
        Object.defineProperty(transport, 'playerId', { value: seat });
      return transport;
    });
    jest.useFakeTimers();
    await mountHost();
    await settled();
    await elapse(QUIET_WINDOW_MS);
    await settled();
    expect(connection.sockets).toHaveLength(2);
    seat = 'host-player-rotated';
    for (let i = 0; i < 4; i++) {
      await elapse(QUIET_WINDOW_MS);
      await settled();
    }
    expect(connection.sockets).toHaveLength(5);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Campaign sync could not connect. Reload this campaign to try again.',
    );
  });
  // --- The quiet window under fake timers (CF-G1..CF-G3, CF-G8, CF-G11) ---

  async function elapse(ms: number): Promise<void> {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  }

  async function delivered(
    connection: IBoundConnection,
    frame: IServerMessage,
  ): Promise<void> {
    await inject(connection, frame);
    await settled();
  }

  it('keeps the continued lineage through a quiet window after the remount (CF-G3)', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const first = await mountHost();
    await settled();
    await delivered(connection, joinBaselineFrame(800_000));
    await delivered(connection, eventFrame(launchFact(3)));

    first.unmount();
    await mountHost();
    await settled();
    // A GM reading the screen: the view hears nothing for a while.
    await elapse(2 * QUIET_WINDOW_MS);
    await delivered(connection, eventFrame(launchFact(4)));

    expect(storedBalance()).toBe(800_000);
    expect(connection.sockets).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
  });

  /** Timers the binding held: what disposing it clears (React's stay). */
  async function windowsDisposed(): Promise<number> {
    const live = jest.getTimerCount();
    cleanup();
    return live - jest.getTimerCount();
  }

  it('ends the quiet window on the first campaign frame, so a quiet view never rejoins (CF-G1)', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    await mountHost();
    await settled();

    await delivered(connection, joinBaselineFrame(800_000));
    await elapse(2 * QUIET_WINDOW_MS);

    expect(connection.connects).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
    // The frame cleared the window, so disposing the binding clears none.
    expect(await windowsDisposed()).toBe(0);
  });

  it('does not end the quiet window on a heartbeat, a proposal or a command refusal (CF-G2)', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    await mountHost();
    await settled();

    await inject(
      connection,
      { kind: 'Heartbeat', matchId: MATCH_ID, ts: '3025-01-01T00:00:00.000Z' },
      proposalFrame(),
      errorFrame('PROGRESSION_BLOCKED', 'campaign-progression-blocked'),
    );
    await elapse(QUIET_WINDOW_MS - 1);
    const withinWindow = connection.connects.length;
    await elapse(1);

    expect(withinWindow).toBe(1);
    expect(connection.connects).toHaveLength(2);
    expect(connection.sockets[0].readyState).toBe(3);
  });

  it('trades the old window for the new one across a rejoin (CF-G8)', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    await mountHost();
    await settled();
    const before = jest.getTimerCount();

    await elapse(QUIET_WINDOW_MS);

    expect(connection.connects).toHaveLength(2);
    expect(jest.getTimerCount()).toBe(before);
    // Exactly one window is armed, the new binding's.
    expect(await windowsDisposed()).toBe(1);
  });

  it('arms no window on an unbound transport (CF-G8)', async () => {
    const connection = installBoundTransport('host', null);
    jest.useFakeTimers();
    await mountHost();
    await settled();

    await elapse(2 * QUIET_WINDOW_MS);

    expect(connection.connects).toHaveLength(1);
    expect(connection.sockets[0].readyState).toBe(1);
    expect(await windowsDisposed()).toBe(0);
  });

  // --- What "already delivered a campaign frame" means (#2236 review note 2) ---
  // A transport counts as heard only while every campaign frame it has
  // dispatched reached an active binding. A frame that arrives while no
  // surface is mounted was never folded into the continued lineage, so the
  // remount keeps the quiet window and recovers through it.

  it('does not remember a first campaign frame that arrives while no surface is mounted', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const first = await mountHost();
    await settled();
    first.unmount();

    await inject(connection, joinBaselineFrame(800_000));
    await mountHost();
    await settled();
    await elapse(QUIET_WINDOW_MS - 1);
    const withinWindow = connection.sockets.length;
    await elapse(1);

    expect(withinWindow).toBe(1);
    expect(connection.sockets).toHaveLength(2);
    expect(connection.sockets[0].readyState).toBe(3);
  });

  it('re-arms the window when a sequenced campaign frame arrives while no surface is mounted', async () => {
    const connection = installReusedBoundTransport();
    jest.useFakeTimers();
    const first = await mountHost();
    await settled();
    await delivered(connection, joinBaselineFrame(800_000));
    await delivered(connection, eventFrame(launchFact(3)));
    first.unmount();

    await inject(connection, eventFrame(launchFact(4)));
    await mountHost();
    await settled();
    await elapse(QUIET_WINDOW_MS - 1);
    const withinWindow = connection.sockets.length;
    await elapse(1);

    // The lineage never folded the third frame, so the remount must not trust it.
    expect(withinWindow).toBe(1);
    expect(connection.sockets).toHaveLength(2);
    expect(connection.sockets[0].readyState).toBe(3);
  });

  // --- Continue only a current lineage (CF-H3) and never an unbound one (CF-H4) ---

  it('does not re-show a lineage that missed a frame while no surface was mounted (CF-H3)', async () => {
    const connection = installReusedBoundTransport();
    const first = await mountHost();
    await settled();
    await inject(connection, joinBaselineFrame(800_000));
    await settled();
    await inject(connection, eventFrame(fundsEvent(1, 750_000)));
    await settled();
    first.unmount();

    await inject(connection, eventFrame(fundsEvent(2, 700_000)));
    resetCampaignStore();
    useCampaignStore().getState().switchCampaign(hostCampaign());
    await mountHost();
    await settled();

    // The held fold stops at 1 while the transport is at 2: not current.
    expect(storedBalance()).toBe(START_BALANCE);
  });

  it('continues a bound lineage whose framing baseline is adopted ahead of the transport cursor (CF-H3)', async () => {
    const connection = installReusedBoundTransport();
    const first = await mountHost();
    await settled();
    await inject(
      connection,
      baselineFrame(4, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        balance: 640_000,
      }),
    );
    first.unmount();

    // A framing baseline is adopted at 0 while the transport cursor stays -1.
    resetCampaignStore();
    useCampaignStore().getState().switchCampaign(hostCampaign());
    await mountHost();
    await settled();
    expect(storedBalance()).toBe(640_000);
    await inject(connection, fundsChangedFrame(5, 600_000));
    expect(storedBalance()).toBe(600_000);
    expect(connection.sockets).toHaveLength(1);
  });

  it('starts a remount on the same unbound transport from EMPTY (CF-H4)', async () => {
    const connection = installBoundTransport('host', null);
    const open = connectMock.getMockImplementation();
    if (!open) throw new Error('no unbound transport');
    connectMock.mockImplementation((input) => {
      const live = getActiveCampaignSyncTransport(input.matchId);
      if (!live) return open(input);
      connection.connects.push(input);
      return live;
    });
    const first = await mountHost();
    await settled();
    await inject(
      connection,
      baselineFrame(4, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        balance: 640_000,
      }),
    );
    expect(storedBalance()).toBe(640_000);
    first.unmount();

    resetCampaignStore();
    useCampaignStore().getState().switchCampaign(hostCampaign());
    await mountHost();
    await settled();

    // Same transport object, but unbound: nothing is retained or re-shown.
    expect(connection.sockets).toHaveLength(1);
    expect(connection.connects).toHaveLength(2);
    expect(storedBalance()).toBe(START_BALANCE);
  });
});
