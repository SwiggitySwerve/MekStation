/**
 * The encounter page a co-op launch hands to host and guests. A hosted
 * mission seats a player only from the server's metadata for its public
 * match id, read with that player's stored co-op bearer; anything it
 * cannot verify ends in a refusal that names the way back in.
 */
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { ICoopCampaignStoredToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import type { MatchLoadFailure } from '@/lib/multiplayer/client';
import type { ICoopMissionEntryPorts } from '@/pages-modules/gameplay/encounters/useCoopMissionEntry';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { openMatchDetails } from '@/components/multiplayer/__tests__/matchDetails.test-support';
import { CoopMissionTacticalPanel } from '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel';
import { useCoopMissionEntry } from '@/pages-modules/gameplay/encounters/useCoopMissionEntry';
import {
  isOpeningAnother,
  noteAskedFor,
} from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { GameSide, GameStatus } from '@/types/gameplay/GameSessionInterfaces';

const sessionCalls: unknown[][] = [];
const sendIntent = jest.fn();
const surfaceProps: Record<string, unknown>[] = [];
let mockRealSurface = false;
let sessionStatus = 'ready';
let sessionError: { reason: string } | null = null;
let sessionClosedInfo: { code?: string; reason?: string } | null = null;
let sessionMirror: unknown = null;
let sessionLoadFailed: MatchLoadFailure = false;
const capabilityCalls: Record<string, unknown>[] = [];
const CAPABILITIES = new Map([['u1', { walkMP: 4, runMP: 6, jumpMP: 0 }]]);

jest.mock('@/pages-modules/multiplayer/useHostedMovementCapabilities', () => ({
  useHostedBattleRoster: (input: Record<string, unknown>) => {
    capabilityCalls.push(input);
    return input.session && input.assigned
      ? {
          capabilities: CAPABILITIES,
          playerAdapted: [{ id: 'u1', weapons: [] }],
        }
      : undefined;
  },
}));

const recordOutcome = jest.fn(async (..._args: unknown[]) => 'recorded');
jest.mock('@/stores/campaign/coopMissionOutcomes', () => ({
  recordCoopBattle: (...args: unknown[]) => recordOutcome(...args),
}));

jest.mock('@/hooks/useMultiplayerSession', () => ({
  useMultiplayerSession: (...args: unknown[]) => {
    sessionCalls.push(args);
    return {
      status: sessionStatus,
      lobbyState: null,
      events: [],
      error: sessionError,
      sendIntent: (intent: unknown) => sendIntent(intent),
      lastSeq: -1,
      mirrorSession: sessionMirror,
      mirrorEvents: [],
      mirrorBlocked: null,
      sendGameIntent: jest.fn(() => true),
      intentError: null,
      clearIntentError: jest.fn(),
      pausedInfo: null,
      closedInfo: sessionClosedInfo,
      projectionSignal: null,
      clientLifecycle: { loadFailed: sessionLoadFailed },
    };
  },
}));

jest.mock('@/components/multiplayer/NetworkedGameSurface', () => ({
  NetworkedGameSurface: (props: Record<string, unknown>) => {
    surfaceProps.push(props);
    if (mockRealSurface) {
      const { NetworkedGameSurface } = jest.requireActual(
        '@/components/multiplayer/NetworkedGameSurface',
      );
      return <NetworkedGameSurface {...props} />;
    }
    return (
      <div data-testid="networked-game-surface">
        {props.roomHeader as React.ReactNode}
      </div>
    );
  },
}));

const mockConnect = jest.fn();
const mockClose = jest.fn();
let mockLive = false;
jest.mock('@/lib/campaign/coop/campaignSyncTransport', () => ({
  getActiveCampaignSyncTransport: () => (mockLive ? {} : null),
  connectStoredCampaignSyncTransport: (options: unknown) => {
    mockConnect(options);
    return { close: mockClose, onFrame: () => () => undefined };
  },
}));

const MATCH_ID = `coop-${'ab'.repeat(32)}`;
const GUEST = 'pid_Guest';
const HOST = 'pid_Host';

function wire(expiresAt: string, playerId = GUEST): string {
  return Buffer.from(
    JSON.stringify({
      playerId,
      issuedAt: '2026-12-14T00:00:00.000Z',
      expiresAt,
      publicKey: 'cHVibGlj',
      signature: 'c2lnbmF0dXJl',
    }),
  ).toString('base64');
}

const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2000-01-01T00:00:00.000Z';

function storedToken(expiresAt = FUTURE): ICoopCampaignStoredToken {
  return {
    matchId: 'session-1',
    playerId: GUEST,
    wireToken: wire(expiresAt),
    displayName: 'Guest',
  };
}

function matchMeta(overrides: Record<string, unknown> = {}): unknown {
  return {
    matchId: MATCH_ID,
    hostPlayerId: HOST,
    playerIds: [HOST, GUEST],
    sideAssignments: [
      { playerId: HOST, side: 'player' },
      { playerId: GUEST, side: 'player' },
    ],
    status: 'active',
    config: {},
    coopMission: {
      campaignId: 'campaign-1',
      sessionId: 'session-1',
      missionId: 'mission-1',
      acceptedHead: { branchId: 'main', revision: 4, effectiveGeneration: 1 },
      requestFingerprint: 'f'.repeat(64),
      deployingPlayerIds: [GUEST, HOST],
    },
    ...overrides,
  };
}

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function ports(
  overrides: Partial<ICoopMissionEntryPorts> = {},
): ICoopMissionEntryPorts & { fetchImpl: jest.Mock } {
  return {
    readSessionId: jest.fn(async () => 'session-1'),
    readCredential: jest.fn(() => storedToken()),
    fetchImpl: jest.fn(async () => response(200, { meta: matchMeta() })),
    now: () => Date.parse('2026-12-14T12:00:00.000Z'),
    ...overrides,
  } as ICoopMissionEntryPorts & { fetchImpl: jest.Mock };
}

function panel(
  props: Partial<React.ComponentProps<typeof CoopMissionTacticalPanel>> = {},
) {
  return (
    <CoopMissionTacticalPanel
      gameSessionId={MATCH_ID}
      encounterCampaignId="campaign-1"
      routeCampaignId="campaign-1"
      routeMissionId="mission-1"
      ports={ports()}
      {...props}
    />
  );
}

function renderPanel(
  props: Partial<React.ComponentProps<typeof CoopMissionTacticalPanel>> = {},
) {
  return render(panel(props));
}

beforeEach(() => {
  useEncounterStore.setState({ loadEncounters: async () => undefined });
  sessionCalls.length = 0;
  surfaceProps.length = 0;
  mockRealSurface = false;
  sessionStatus = 'ready';
  sessionError = null;
  sessionClosedInfo = null;
  sessionMirror = null;
  sessionLoadFailed = false;
  capabilityCalls.length = 0;
  recordOutcome.mockClear();
  mockConnect.mockClear();
  mockClose.mockClear();
  mockLive = false;
});

describe('CoopMissionTacticalPanel', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('fills the match viewport and keeps a single co-op warning inside Match Details', async () => {
    sessionMirror = createDemoSession();
    mockRealSurface = true;
    const onCopy = jest.fn(async () => false);
    renderPanel({
      details: {
        encounterName: 'Long Pond',
        description: 'Protect the convoy.',
        onCopy,
      },
    });
    const board = await screen.findByTestId('networked-game-surface');
    expect(board).toHaveAttribute('data-fit-viewport', 'true');
    expect(board.closest('[data-layout="match"]')).not.toBeNull();
    expect(screen.queryByText(/Co-op missions may fail/)).toBeNull();
    const details = within(openMatchDetails());
    expect(details.getByText(/Co-op missions may fail/)).toBeInTheDocument();
    expect(details.getAllByText('Preview')).toHaveLength(1);
    expect(details.queryByText(/Hosted matches may stop/)).toBeNull();
    expect(details.getByText('Long Pond')).toBeVisible();
    expect(details.getByText('Protect the convoy.')).toBeVisible();
    expect(
      details.getByRole('link', { name: 'Back to Missions' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/missions');
    expect(
      details.getByRole('link', { name: 'Open campaign' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1');
    fireEvent.click(details.getByRole('button', { name: 'Copy Encounter' }));
    expect(await details.findByText('Failed to copy encounter')).toBeVisible();
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for an encounter that is not a hosted co-op mission', () => {
    const p = ports();
    const { container } = renderPanel({
      gameSessionId: 'session-local-1',
      ports: p,
    });
    expect(container).toBeEmptyDOMElement();
    expect(p.fetchImpl).not.toHaveBeenCalled();
    expect(sessionCalls).toHaveLength(0);
  });

  it('seats a deploying player from the server metadata it read with the stored bearer', async () => {
    const p = ports();
    renderPanel({ ports: p });
    await screen.findByTestId('networked-game-surface');

    const [url, init] = p.fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/multiplayer/matches/${MATCH_ID}`);
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${storedToken().wireToken}`,
    );

    const last = sessionCalls[sessionCalls.length - 1];
    expect(last[1]).toBe(MATCH_ID);
    expect(last[2]).toEqual({
      playerId: GUEST,
      token: storedToken().wireToken,
    });
    expect(String(last[0])).not.toContain('token');

    const props = surfaceProps[surfaceProps.length - 1];
    expect(props.verifiedLocalSide).toBe(GameSide.Player);
    expect(props.playerId).toBe(GUEST);
    expect(props.hostPlayerId).toBe(HOST);
  });

  it.each([
    ['opens and closes the connection of', HOST, false, 1],
    ['leaves an open connection alone for', HOST, true, 0],
    ['opens none for the guest instead of', GUEST, false, 0],
  ])(
    '%s the game master, whom the battle waits for',
    async (_, who, live, n) => {
      mockLive = live;
      const p = ports({
        readCredential: jest.fn(() => ({
          ...storedToken(),
          playerId: who,
          wireToken: wire(FUTURE, who),
        })),
      });
      const { unmount } = renderPanel({ ports: p });
      await screen.findByTestId('networked-game-surface');
      expect(mockConnect.mock.calls).toEqual(
        n
          ? [
              [
                {
                  expectedCampaignId: 'campaign-1',
                  matchId: 'session-1',
                  role: 'host',
                },
              ],
            ]
          : [],
      );
      unmount();
      expect(mockClose).toHaveBeenCalledTimes(n);
    },
  );

  it('refuses an expired bearer before any request and names the rejoin path', async () => {
    const p = ports({ readCredential: jest.fn(() => storedToken(PAST)) });
    renderPanel({
      ports: p,
      renderPage: (body) => (
        <section data-testid="encounter-detail-page">{body}</section>
      ),
    });
    const refusal = await screen.findByTestId('coop-mission-refusal');
    expect(screen.getByTestId('encounter-detail-page')).toContainElement(
      refusal,
    );
    expect(screen.queryByTestId('lobby-match-surface')).toBeNull();
    expect(refusal).toHaveTextContent(/expired/i);
    expect(
      screen.getByRole('link', { name: /rejoin this mission/i }),
    ).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/missions/mission-1/launch',
    );
    expect(p.fetchImpl).not.toHaveBeenCalled();
    expect(sessionCalls).toHaveLength(0);
  });

  it('refuses when no co-op bearer is stored for the campaign session', async () => {
    const p = ports({ readCredential: jest.fn(() => null) });
    renderPanel({ ports: p });
    expect(await screen.findByTestId('coop-mission-refusal')).toBeVisible();
    expect(p.fetchImpl).not.toHaveBeenCalled();
    expect(sessionCalls).toHaveLength(0);
  });

  it('refuses a bearer the server rejects', async () => {
    const p = ports({
      fetchImpl: jest.fn(async () => response(401, { error: 'Unauthorized' })),
    });
    renderPanel({ ports: p });
    const refusal = await screen.findByTestId('coop-mission-refusal');
    expect(refusal).toHaveTextContent(/could not verify/i);
    expect(sessionCalls).toHaveLength(0);
  });

  it('refuses a server binding to another mission than the route expects', async () => {
    const p = ports();
    renderPanel({ ports: p, routeMissionId: 'mission-2' });
    expect(await screen.findByTestId('coop-mission-refusal')).toBeVisible();
    expect(sessionCalls).toHaveLength(0);
  });

  it('refuses a route that names another campaign than the encounter', async () => {
    const p = ports();
    renderPanel({ ports: p, routeCampaignId: 'campaign-2' });
    expect(await screen.findByTestId('coop-mission-refusal')).toBeVisible();
    expect(p.fetchImpl).not.toHaveBeenCalled();
  });

  it('sends a participant who did not deploy to command HQ, not the map', async () => {
    const meta = matchMeta() as { coopMission: Record<string, unknown> };
    const p = ports({
      fetchImpl: jest.fn(async () =>
        response(200, {
          meta: {
            ...meta,
            coopMission: { ...meta.coopMission, deployingPlayerIds: [HOST] },
          },
        }),
      ),
    });
    renderPanel({ ports: p });
    expect(await screen.findByTestId('coop-mission-command-hq')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /open campaign command/i }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1');
    expect(sessionCalls).toHaveLength(0);
  });

  it('shows the game master in command HQ the live battle with no orders', async () => {
    sessionMirror = createDemoSession();
    mockRealSurface = true;
    const meta = matchMeta() as { coopMission: Record<string, unknown> };
    const p = ports({
      readCredential: jest.fn(() => ({
        ...storedToken(),
        playerId: HOST,
        wireToken: wire(FUTURE, HOST),
      })),
      fetchImpl: jest.fn(async () =>
        response(200, {
          meta: {
            ...meta,
            coopMission: { ...meta.coopMission, deployingPlayerIds: [GUEST] },
          },
        }),
      ),
    });
    renderPanel({ ports: p });
    await screen.findByTestId('networked-game-surface');

    expect(screen.getByTestId('compact-details-action')).toHaveAttribute(
      'title',
      'Game Master Tools',
    );
    expect(screen.queryByTestId('compact-orders')).toBeNull();
    expect(screen.queryByTestId('coop-mission-details')).toBeNull();
    const access = within(openMatchDetails()).getByRole('group', {
      name: 'Mission access',
    });
    expect(within(access).getByText('Game Master')).toBeVisible();
    expect(within(access).getByText('Watching')).toBeVisible();
    expect(screen.queryByTestId('coop-mission-command-hq')).toBeNull();
    const props = surfaceProps[surfaceProps.length - 1];
    expect(sessionCalls.at(-1)?.[3]).toEqual({ verifiedMissionHostId: HOST });
    expect(props.spectator).toBe(true);
    expect(props.verifiedLocalSide).toBeUndefined();
    expect(props.onPreviewRewind).toEqual(expect.any(Function));
    expect(props.onConfirmRewind).toEqual(expect.any(Function));
    (props.onRevealUnit as (...args: string[]) => void)(
      'enemy-1',
      'contact',
      GameSide.Player,
    );
    expect(sendIntent).toHaveBeenLastCalledWith({
      kind: 'RevealUnit',
      unitId: 'enemy-1',
      detail: 'contact',
      toSide: GameSide.Player,
    });
  });

  it.each([HOST, GUEST])(
    'gives deployed player %s no controls to reveal units or rewind',
    async (playerId) => {
      renderPanel({
        ports: ports({
          readCredential: () => ({
            ...storedToken(),
            playerId,
            wireToken: wire(FUTURE, playerId),
          }),
        }),
      });
      await screen.findByTestId('networked-game-surface');
      const props = surfaceProps[surfaceProps.length - 1];
      expect(props.playerId).toBe(playerId);
      expect(props.verifiedLocalSide).toBe(GameSide.Player);
      expect(props.onRevealUnit).toBeUndefined();
      expect(props.onPreviewRewind).toBeUndefined();
      expect(props.onConfirmRewind).toBeUndefined();
    },
  );

  it('hands the planner capabilities derived with the recorded assigned copies', async () => {
    const assignedCatalogUnits = [
      {
        sessionUnitId: 'u1',
        unit: { unitId: 'u1', unitRef: 'mech:atlas' },
        digest: 'a'.repeat(64),
      },
    ];
    const meta = matchMeta() as { coopMission: Record<string, unknown> };
    const p = ports({
      fetchImpl: jest.fn(async () =>
        response(200, {
          meta: {
            ...meta,
            coopMission: { ...meta.coopMission, assignedCatalogUnits },
          },
        }),
      ),
    });
    sessionMirror = { currentState: { sequencedTurns: true } };
    renderPanel({ ports: p });
    await screen.findByTestId('networked-game-surface');

    await waitFor(() => {
      expect(surfaceProps[surfaceProps.length - 1].playerAdapted).toEqual([
        { id: 'u1', weapons: [] },
      ]);
      expect(surfaceProps[surfaceProps.length - 1].movementCapabilities).toBe(
        CAPABILITIES,
      );
    });
    const last = capabilityCalls[capabilityCalls.length - 1];
    expect(last.session).toBe(sessionMirror);
    expect(last.viewer).toBe(GameSide.Player);
    expect(last.assigned).toEqual({
      kind: 'listed',
      units: assignedCatalogUnits,
    });
    expect(p.fetchImpl).toHaveBeenCalledTimes(2);
    const [, init] = p.fetchImpl.mock.calls[1] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${storedToken().wireToken}`,
    );
  });

  it('reads no assigned list and supplies no capabilities without an alternating mirror', async () => {
    const p = ports();
    renderPanel({ ports: p });
    await screen.findByTestId('networked-game-surface');
    expect(p.fetchImpl).toHaveBeenCalledTimes(1);
    expect(
      surfaceProps[surfaceProps.length - 1].movementCapabilities,
    ).toBeUndefined();
  });

  it.each([
    ['an expired', 'SIGN_IN_EXPIRED', /sign-in has expired/],
    ['a refused', 'SIGN_IN_REFUSED', /could not verify your co-op sign-in/],
  ])(
    'shows %s sign-in as a rejoin path instead of an empty map',
    async (_, code, text) => {
      sessionStatus = 'closed';
      sessionClosedInfo = { code, reason: 'ended' };
      renderPanel();
      expect(
        await screen.findByTestId('coop-mission-refusal'),
      ).toHaveTextContent(text);
      await waitFor(() =>
        expect(screen.queryByTestId('networked-game-surface')).toBeNull(),
      );
    },
  );

  it.each([
    ['shows the end of a battle', 'completed', 'coop-mission-completed'],
    ['asks only once about a battle', 'active', 'networked-game-surface'],
  ])('%s the server no longer runs', async (_, status, shown) => {
    sessionStatus = 'closed';
    sessionClosedInfo = { code: 'UNKNOWN_MATCH', reason: 'unknown-match' };
    const p = ports();
    p.fetchImpl
      .mockResolvedValueOnce(response(200, { meta: matchMeta() }))
      .mockResolvedValue(response(200, { meta: matchMeta({ status }) }));
    renderPanel({ ports: p });
    await waitFor(() => expect(p.fetchImpl).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId(shown)).toBeVisible();
    expect(p.fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('says that the server is settling the battle, and shows no map', async () => {
    sessionStatus = 'closed';
    sessionClosedInfo = { code: 'MATCH_SETTLING', reason: 'settling' };
    renderPanel();
    expect(
      await screen.findByText('The Computer Is Fighting This Battle'),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open missions' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/campaign-1\/missions$/),
    );
    expect(screen.queryByTestId('networked-game-surface')).toBeNull();
  });

  it('shows the connection failure once while co-op reconnects', async () => {
    mockRealSurface = true;
    sessionStatus = 'connecting';
    sessionError = { reason: 'The host lost connection.' };
    renderPanel();
    expect(await screen.findByText(sessionError.reason)).toBeVisible();
  });

  it('keeps the battle and links the campaign while the server cannot load it', async () => {
    sessionStatus = 'connecting';
    sessionLoadFailed = 'retrying';
    const p = ports();
    renderPanel({ ports: p });
    expect(
      await screen.findByRole('link', { name: 'Open campaign' }),
    ).toBeVisible();
    expect(screen.getByTestId('networked-game-surface')).toBeVisible();
    expect(p.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('puts the result on the campaign when the battle ends', async () => {
    sessionMirror = { currentState: { status: GameStatus.Completed } };
    const p = ports();
    renderPanel({ ports: p });
    await waitFor(() =>
      expect(recordOutcome).toHaveBeenCalledWith(
        'campaign-1',
        { missionId: 'mission-1', matchId: MATCH_ID },
        p.fetchImpl,
      ),
    );
  });

  it('reads the encounters again after the end until this one is completed', async () => {
    jest.useFakeTimers();
    const load = jest.fn(async () => {
      const status =
        load.mock.calls.length < 2
          ? EncounterStatus.Launched
          : EncounterStatus.Completed;
      useEncounterStore.setState({
        encounters: [
          { id: 'enc-1', gameSessionId: MATCH_ID, status } as IEncounter,
        ],
      });
    });
    useEncounterStore.setState({ encounters: [], loadEncounters: load });
    const { rerender } = renderPanel();
    await screen.findByTestId('networked-game-surface');
    expect(load).not.toHaveBeenCalled();

    sessionMirror = { currentState: { status: GameStatus.Completed } };
    rerender(panel());
    // The new ports make the page check the seat again before it reads.
    expect(screen.queryByTestId('networked-game-surface')).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('networked-game-surface')).toBeVisible();
    expect(load).not.toHaveBeenCalled();
    // At once, then after a second; the stored end stops all later readings.
    for (const [wait, readings] of [
      [0, 1],
      [999, 1],
      [1, 2],
      [15_000, 2],
    ] as const) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(wait);
      });
      expect(load).toHaveBeenCalledTimes(readings);
    }
  });

  it('puts the result on the campaign when the page opens after the end', async () => {
    const p = ports({
      fetchImpl: jest.fn(async () =>
        response(200, { meta: matchMeta({ status: 'completed' }) }),
      ),
    });
    renderPanel({ ports: p });
    expect(await screen.findByTestId('coop-mission-completed')).toBeVisible();
    await waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1));
    expect(recordOutcome.mock.calls[0][1]).toEqual({
      missionId: 'mission-1',
      matchId: MATCH_ID,
    });
  });
});

describe('the campaign a mission page opens by itself', () => {
  const usual = useCampaignPersistenceStore.getState().loadCampaign;
  const loadCampaign = jest.fn(async () => false);
  const enter = () =>
    renderHook(() =>
      useCoopMissionEntry({
        gameSessionId: MATCH_ID,
        encounterCampaignId: 'campaign-1',
        routeCampaignId: 'campaign-1',
        routeMissionId: 'mission-1',
      }),
    );

  beforeEach(() => {
    loadCampaign.mockClear();
    useCampaignPersistenceStore.setState({ loadCampaign });
  });
  afterEach(() => {
    noteAskedFor(null);
    useCampaignPersistenceStore.setState({ loadCampaign: usual });
    useCampaignStore().setState({ campaign: null });
  });

  it.each([
    ['is opened', false, 1],
    ['is not opened once the player left while the page was loading', true, 0],
  ])('%s', async (_name, leaves, times) => {
    const { result, unmount } = enter();
    if (leaves) {
      unmount();
      // As long as the code of the page takes, and then some.
      for (let i = 0; i < 20; i += 1)
        await act(async () => new Promise((resolve) => setTimeout(resolve)));
    } else
      await waitFor(() => expect(result.current.state.kind).toBe('refused'));
    expect(loadCampaign).toHaveBeenCalledTimes(times);
  });

  it('stays open when another one was being read', async () => {
    useCampaignStore().setState({
      campaign: { ...createCampaign('Held', 'mercenary'), id: 'campaign-1' },
    });
    noteAskedFor('elsewhere', 'campaign-1');
    const { result } = enter();
    await waitFor(() => expect(result.current.state.kind).toBe('refused'));
    expect(isOpeningAnother('campaign-1')).toBe(false);
    expect(loadCampaign).not.toHaveBeenCalled();
  });
});
