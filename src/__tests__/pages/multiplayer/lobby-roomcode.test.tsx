/**
 * Multiplayer lobby page — game-surface integration test.
 *
 * Per `complete-multiplayer-game-surface` task 7.3: the page renders the
 * lobby panel while `status === 'lobby'` and the networked game surface
 * once the lobby flips to `status === 'active'`.
 *
 * Lives under `src/__tests__/pages/` (not `src/pages/__tests__/`) so the
 * Next.js route validator does not treat the spec as a broken route.
 */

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

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import {
  BattleViewportContext,
  type IBattleViewportController,
} from '@/components/common/BattleViewport';
import { openMatchDetails } from '@/components/multiplayer/__tests__/matchDetails.test-support';
import { IntentNoticeKind } from '@/hooks/useMultiplayerSession';
import { commitGmCombatRewind } from '@/lib/multiplayer/client/commitGmCombatRewind';
import { previewGmCombatRewind } from '@/lib/multiplayer/client/previewGmCombatRewind';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  readLaunchedMatchId,
  readMultiplayerMatchId,
  readMultiplayerToken,
  storeMultiplayerToken,
} from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import { usePlayerSession } from '@/pages-modules/multiplayer/usePlayerSession';
import { protectIdentity } from '@/stores/__tests__/identity.test-helpers';
import { useIdentityStore } from '@/stores/useIdentityStore';
import { GameSide, GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import {
  decodeTokenFromWire,
  encodeTokenForWire,
} from '@/types/multiplayer/Player';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

// =============================================================================
// Mocks
// =============================================================================

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));

const mockReload = jest.fn();
let mockRoom = 'ROOM01';

const mockPush = jest.fn(async () => true);
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { roomCode: mockRoom },
    reload: mockReload,
    push: mockPush,
  }),
}));

// The networked game surface needs only the hook's contract — the hook
// itself is exercised by its own suite. A mutable holder lets each test
// swap the lobby status before render.
let mockSession: IUseMultiplayerSessionResult;
const mockUseSession = jest.fn((..._args: unknown[]) => mockSession);
jest.mock('@/hooks/useMultiplayerSession', () => ({
  ...jest.requireActual('@/hooks/useMultiplayerSession'),
  useMultiplayerSession: (...args: unknown[]) => mockUseSession(...args),
}));

// The planner-capability hook is exercised by its own suite; here only the
// page's inputs to it and its hand-off to the surface matter.
const mockCapabilityInputs: Record<string, unknown>[] = [];
let mockCapabilities: ReadonlyMap<string, unknown> | undefined;
jest.mock('@/pages-modules/multiplayer/useHostedMovementCapabilities', () => ({
  useHostedBattleRoster: (input: Record<string, unknown>) => {
    mockCapabilityInputs.push(input);
    return mockCapabilities
      ? {
          capabilities: mockCapabilities,
          playerAdapted: [{ id: 'p1', weapons: [] }],
        }
      : undefined;
  },
}));

const mockSurfaceProps: Record<string, unknown>[] = [];
jest.mock('@/components/multiplayer/NetworkedGameSurface', () => {
  const actual = jest.requireActual(
    '@/components/multiplayer/NetworkedGameSurface',
  );
  const { createElement } = jest.requireActual('react');
  return {
    ...actual,
    NetworkedGameSurface: (props: Record<string, unknown>) => {
      mockSurfaceProps.push(props);
      return createElement(actual.NetworkedGameSurface, props);
    },
  };
});

jest.mock('@/lib/multiplayer/client/previewGmCombatRewind', () => ({
  previewGmCombatRewind: jest.fn(),
}));

jest.mock('@/lib/multiplayer/client/commitGmCombatRewind', () => ({
  commitGmCombatRewind: jest.fn(),
  GmCombatRewindTransportError: class GmCombatRewindTransportError extends Error {
    override readonly name = 'GmCombatRewindTransportError';
  },
}));

import LobbyPage from '@/pages/multiplayer/lobby/[roomCode]';

const mockedPreviewGmCombatRewind =
  previewGmCombatRewind as jest.MockedFunction<typeof previewGmCombatRewind>;
const mockedCommitGmCombatRewind = commitGmCombatRewind as jest.MockedFunction<
  typeof commitGmCombatRewind
>;

// =============================================================================
// Fixtures
// =============================================================================

const PLAYER_ID = 'pid_3yJ8Qw1aBcDeFgHiJkLmNoPqRsTuVwXyZ';
const HEAD_DIGEST =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function wireToken(
  expiresAt = '2099-01-01T00:00:00.000Z',
  playerId = PLAYER_ID,
): string {
  return encodeTokenForWire({
    playerId,
    issuedAt: '2026-05-19T00:00:00.000Z',
    expiresAt,
    publicKey: 'cHVibGljLWtleQ==',
    signature: 'c2lnbmF0dXJl',
  });
}

function lobbyState(status: 'lobby' | 'active'): ILobbyUpdated {
  return {
    kind: 'LobbyUpdated',
    matchId: 'match-1',
    ts: '2026-05-19T00:00:00.000Z',
    status,
    hostPlayerId: PLAYER_ID,
    seats: [
      {
        slotId: 'alpha-1',
        side: 'Alpha',
        seatNumber: 1,
        occupant: { playerId: PLAYER_ID, displayName: 'Host' },
        kind: 'human',
        ready: true,
      },
      {
        slotId: 'bravo-1',
        side: 'Bravo',
        seatNumber: 1,
        occupant: { playerId: 'pid_guest', displayName: 'Guest' },
        kind: 'human',
        ready: true,
      },
    ],
  };
}

function buildMirror(sequencedTurns = false) {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    { sequencedTurns, id: 'match-1', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  if (!sequencedTurns) {
    session = rollInitiative(session, GameSide.Player);
    session = advancePhase(session);
  }
  return {
    mirror: buildMirrorSession(session.events),
    events: session.events,
  };
}

function baseSession(status: 'lobby' | 'active'): IUseMultiplayerSessionResult {
  const { mirror, events } = buildMirror();
  return {
    status: status === 'active' ? 'ready' : 'connecting',
    lobbyState: lobbyState(status),
    ownPicks: null,
    events: [],
    error: null,
    sendIntent: jest.fn(),
    lastSeq: -1,
    mirrorSession: status === 'active' ? mirror : null,
    mirrorEvents: status === 'active' ? events : [],
    wentBackTo: null,
    mirrorBlocked: null,
    sendGameIntent: jest.fn(() => true),
    intentError: null,
    reconnectNow: null,
    clearIntentError: jest.fn(),
    pausedInfo: null,
    closedInfo: null,
    projectionSignal: null,
  };
}

function rememberSignIn(displayName = 'Host'): void {
  const wire = wireToken();
  const token = decodeTokenFromWire(wire);
  if (!token) throw new Error('Invalid test token');
  storeMultiplayerToken(
    mockRoom,
    { wireToken: wire, token, displayName },
    'match-1',
  );
}

function mockFetch(headStatus = 200): void {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/matches/match-1/head') {
      return {
        ok: headStatus === 200,
        status: headStatus,
        json: async () => ({
          branchId: 'main',
          revision: 5,
          effectiveGeneration: 1,
          digest: HEAD_DIGEST,
          rewindPoints: [
            { revision: 4, orderFirstRevision: 3, turn: 1, phase: 'movement' },
          ],
        }),
      } as Response;
    }
    if (url.includes('/api/multiplayer/invites/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ matchId: 'match-1', status: 'lobby' }),
      } as Response;
    }
    if (url.includes('/api/multiplayer/auth/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          token: wireToken(),
          playerId: PLAYER_ID,
          displayName: 'Host',
        }),
      } as Response;
    }
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  }) as unknown as typeof fetch;
}

/**
 * Drive the page past the vault-unlock gate: type a password, click
 * "Connect to Lobby", wait for the token mint to resolve.
 */
async function unlockVault(): Promise<void> {
  await waitFor(() =>
    expect(screen.getByLabelText('Vault Password')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText('Vault Password'), {
    target: { value: 'hunter2' },
  });
  await act(async () => {
    fireEvent.click(screen.getByText('Connect to Lobby'));
  });
}

/** Opens Match Details from the board, as a player would. */
async function openBattleMenu(): Promise<HTMLElement> {
  await screen.findByTestId('compact-menu');
  expect(screen.queryByTestId('networked-surface-side')).toBeNull();
  return openMatchDetails();
}

// =============================================================================
// Tests
// =============================================================================

// The player of these tests chose to have a password, unless one says not.
beforeEach(() => {
  protectIdentity();
});

afterEach(() => {
  document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
});

/** A connection that was lost and has a retry on the way. */
const reconnecting = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: false,
  reconnectScheduled: true,
  recoveringFromGap: false,
};

describe('Multiplayer lobby page — surface swap on status', () => {
  beforeEach(() => {
    mockCapabilityInputs.length = 0;
    mockSurfaceProps.length = 0;
    mockCapabilities = undefined;
  });

  it('shows why the server refused an order', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'ready',
      intentError: { reason: 'Choose your unit first.' },
    };
    render(<LobbyPage />);
    await unlockVault();
    expect(
      await screen.findByText('Choose your unit first.'),
    ).toBeInTheDocument();
  });

  it('keeps the room code away from the invitation for friends at home', async () => {
    mockSession = { ...baseSession('lobby'), status: 'ready' };
    render(<LobbyPage />);
    await unlockVault();

    const code = await screen.findByRole('button', { name: 'Room Code' });
    expect(code).toBeVisible();
    expect(screen.queryByTestId('room-code')).toBeNull();
    fireEvent.click(code);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('Join on This Computer');
    expect(within(dialog).getByTestId('room-code')).toHaveTextContent('ROOM01');
    expect(dialog).toHaveTextContent('For another device, use Home Network.');
  });

  describe('without a password', () => {
    beforeEach(() => {
      window.sessionStorage.clear();
      useIdentityStore.setState(useIdentityStore.getInitialState(), true);
      mockFetch();
      const others = global.fetch;
      global.fetch = jest.fn(async (...request: Parameters<typeof fetch>) =>
        request[0] === '/api/vault/identity'
          ? ({
              ok: true,
              status: 200,
              json: async () => ({
                hasIdentity: true,
                publicIdentity: { displayName: 'Host' },
                hasPassword: false,
              }),
            } as Response)
          : others(...request),
      ) as unknown as typeof fetch;
    });
    const mints = () =>
      jest
        .mocked(global.fetch)
        .mock.calls.filter(([url]) => String(url).includes('/auth/token'))
        .length;

    it('retries a failed identity read without assuming a password', async () => {
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      const real = global.fetch;
      global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
        if (args[0] === '/api/vault/identity') throw new Error('offline');
        return real(...args);
      }) as typeof fetch;
      render(<LobbyPage />);
      const message =
        'Your identity could not be read. Check that MekStation is running.';
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      const retry = screen.getByRole('button', { name: 'Try Again' });
      expect(alert.compareDocumentPosition(retry)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(retry).toHaveAccessibleDescription(message);
      expect(screen.queryByLabelText('Vault Password')).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Connect to Lobby' }),
      ).toBeNull();
      expect(screen.getByText('Preview')).toBeVisible();
      await act(async () => fireEvent.click(retry));
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(mints()).toBe(0);
      global.fetch = real;
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      await screen.findByTestId('match-setup');
      expect(mints()).toBe(1);
    });
    it('can retry after a restored sign-in is refused before the password setting is known', async () => {
      rememberSignIn();
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      const page = render(<LobbyPage />);
      await screen.findByTestId('match-setup');
      mockSession = {
        ...baseSession('lobby'),
        status: 'closed',
        closedInfo: { code: 'SIGN_IN_REFUSED', reason: 'refused' },
      };
      page.rerender(<LobbyPage />);
      await screen.findByText(/The server did not accept your sign-in/);
      expect(
        screen.getByRole('button', { name: 'Connect to Lobby' }),
      ).toBeEnabled();
      expect(mints()).toBe(0);
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      fireEvent.click(screen.getByRole('button', { name: 'Connect to Lobby' }));
      await screen.findByTestId('match-setup');
      expect(mints()).toBe(1);
    });

    it('sends home guests back through the door without a vault prompt', async () => {
      document.cookie = 'mekstation_door=1; Path=/';
      try {
        render(<LobbyPage />);
        expect(
          await screen.findByRole('button', { name: 'Back to the Game' }),
        ).toBeEnabled();
        expect(screen.queryByLabelText('Vault Password')).toBeNull();
        expect(
          jest.mocked(global.fetch).mock.calls.map(([url]) => url),
        ).not.toContain('/api/vault/identity');
      } finally {
        document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
      }
    });
    it('opens the lobby by itself', async () => {
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      render(<LobbyPage />);
      expect(screen.queryByRole('button')).toBeNull();
      await screen.findByTestId('match-setup');
      expect(mints()).toBe(1);
    });

    it('signs in again by itself when the sign-in has expired', async () => {
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      const page = render(<LobbyPage />);
      await screen.findByTestId('match-setup');
      const closed = {
        ...baseSession('lobby'),
        status: 'closed' as const,
        closedInfo: { code: 'SIGN_IN_EXPIRED', reason: 'expired' },
      };
      mockSession = closed;
      page.rerender(<LobbyPage />);
      await waitFor(() => expect(mints()).toBe(2));
      expect(screen.queryByLabelText('Vault Password')).toBeNull();
    });

    it('waits for the player when the server refused the sign-in', async () => {
      mockSession = { ...baseSession('lobby'), status: 'ready' };
      const page = render(<LobbyPage />);
      await screen.findByTestId('match-setup');
      mockSession = {
        ...baseSession('lobby'),
        status: 'closed',
        closedInfo: { code: 'SIGN_IN_REFUSED', reason: 'refused' },
      };
      page.rerender(<LobbyPage />);
      expect(
        await screen.findByText(/The server did not accept your sign-in/),
      ).toBeVisible();
      expect(screen.queryByLabelText('Vault Password')).toBeNull();
      expect(mints()).toBe(1);

      mockSession = { ...baseSession('lobby'), status: 'ready' };
      fireEvent.click(screen.getByRole('button', { name: 'Connect to Lobby' }));
      await screen.findByTestId('match-setup');
      expect(mints()).toBe(2);
    });
  });

  it('asks a player who signed in on the Multiplayer page for no password', async () => {
    window.sessionStorage.clear();
    window.history.pushState({}, '', '/multiplayer');
    const hub = renderHook(() => usePlayerSession());
    act(() =>
      hub.result.current[1]({
        wireToken: wireToken(),
        token: decodeTokenFromWire(wireToken()),
        displayName: 'Joiner',
      } as MultiplayerTokenState),
    );
    window.history.pushState({}, '', '/multiplayer/lobby/ROOM01');
    hub.unmount();

    const lobby = render(<LobbyPage />);
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    await screen.findByTestId('multiplayer-lobby-page');

    // Any other page forgets the sign-in.
    window.history.pushState({}, '', '/');
    lobby.unmount();
    window.sessionStorage.clear();
    render(<LobbyPage />);
    expect(screen.getByLabelText('Vault Password')).toBeInTheDocument();
  });

  it.each([
    ['', true],
    ['mekstation_door=1', false],
  ])('tells a newcomer that the lobby is full: %s', async (cookie, watch) => {
    const door = jest.spyOn(document, 'cookie', 'get').mockReturnValue(cookie);
    try {
      window.sessionStorage.clear();
      mockFetch();
      if (cookie) rememberSignIn();
      mockReload.mockClear();
      mockSession = {
        ...baseSession('lobby'),
        status: 'closed',
        lobbyState: null,
        closedInfo: {
          code: 'AUTH_REJECTED',
          reason: 'not an active member of this match',
        },
      };
      render(<LobbyPage />);
      if (!cookie) await unlockVault();

      const full = await screen.findByTestId('multiplayer-lobby-full');
      expect(full).toHaveTextContent('Every seat is taken. Ask the host');
      expect(full).not.toHaveTextContent('no longer');
      // A friend from the home network has no Multiplayer page to go to.
      expect(/you can watch it/.test(full.textContent ?? '')).toBe(watch);
      expect(screen.queryByText('Joining lobby...')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      expect(mockReload).toHaveBeenCalledTimes(1);
    } finally {
      door.mockRestore();
      window.sessionStorage.clear();
    }
  });

  it.each([
    [
      'membership revoked',
      'You no longer have a seat. The host gave it to the computer. Ask the host to open one, then try again. Once the battle starts, you can watch it from the Multiplayer page.',
    ],
    // Coming back to a lost seat, the page cannot tell who gave it away.
    [
      'not an active member of this match',
      'You lost your seat. The computer has it now. Ask the host',
    ],
  ])('tells a player what happened to the seat: %s', async (reason, text) => {
    mockSession = baseSession('lobby');
    const { rerender } = render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('match-setup');

    const lobby = lobbyState('lobby');
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      lobbyState: {
        ...lobby,
        seats: lobby.seats.map((seat) =>
          seat.slotId === 'alpha-1'
            ? { ...seat, kind: 'ai', occupant: null }
            : seat,
        ),
      },
      closedInfo: { code: 'AUTH_REJECTED', reason },
    };
    rerender(<LobbyPage />);
    expect(screen.getByTestId('multiplayer-lobby-full')).toHaveTextContent(
      text,
    );
  });

  it("hands the planner the capabilities derived for this seat's side", async () => {
    mockCapabilities = new Map([['player-1', { walkMP: 4, runMP: 6 }]]);
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    await screen.findByTestId('networked-game-surface');
    expect(mockSurfaceProps[mockSurfaceProps.length - 1].playerAdapted).toEqual(
      [{ id: 'p1', weapons: [] }],
    );
    expect(
      mockSurfaceProps[mockSurfaceProps.length - 1].movementCapabilities,
    ).toBe(mockCapabilities);
    const last = mockCapabilityInputs[mockCapabilityInputs.length - 1];
    expect(last.session).toBe(mockSession.mirrorSession);
    expect(last.viewer).toEqual([GameSide.Player]);
    expect(last.assigned).toEqual({ kind: 'none' });
  });

  it('asks for no side when this identity holds no seat', async () => {
    const active = baseSession('active');
    mockSession = {
      ...active,
      lobbyState: {
        ...lobbyState('active'),
        seats: lobbyState('active').seats.map((seat) =>
          seat.slotId === 'alpha-1' ? { ...seat, occupant: null } : seat,
        ),
      },
    };
    render(<LobbyPage />);
    await unlockVault();

    await screen.findByTestId('networked-game-surface');
    const last = mockCapabilityInputs[mockCapabilityInputs.length - 1];
    expect(last.viewer).toEqual([]);
  });

  it('shows a terminal Reload action instead of Joining for an unsupported reader', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'reload-required',
      lobbyState: null,
      error: {
        code: 'reload-required',
        reason: 'reload-required: Reload this tab to open this match.',
      },
    };
    render(<LobbyPage />);
    await unlockVault();
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Reload this tab');
    expect(screen.queryByText('Joining lobby...')).not.toBeInTheDocument();
  });
  beforeEach(() => {
    mockReload.mockClear();
    mockFetch();
    // The page persists the minted identity per room code (umbrella
    // 6.4's cold-reload resume), so a prior test's mint would skip this
    // test's Unlock-vault prompt. Each test starts identity-less.
    window.sessionStorage.clear();
    mockedPreviewGmCombatRewind.mockReset();
    mockedPreviewGmCombatRewind.mockResolvedValue({ kind: 'unavailable' });
    mockedCommitGmCombatRewind.mockReset();
  });

  it('mounts the networked game surface once the lobby flips to active', async () => {
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    await waitFor(() =>
      expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument(),
    );
    // The prior placeholder routed the player to `/gameplay`; the real
    // surface never does.
    const links = screen.queryAllByRole('link', { hidden: true });
    for (const link of links) {
      expect(link).not.toHaveAttribute('href', '/gameplay');
    }
  });

  it('puts Close Guest Access above the board when the result arrives before the seats update', async () => {
    const other = global.fetch;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
      input === '/api/multiplayer/home-door'
        ? Promise.resolve({
            ok: true,
            json: async () => ({
              addresses: [],
              status: {
                open: true,
                matchId: 'match-1',
                url: 'http://192.168.1.20:3816',
                code: 'ABCDEF12',
                guests: [],
                designs: [],
              },
            }),
          } as Response)
        : other(input, init),
    );
    mockSession = baseSession('active');
    const { rerender } = render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('networked-game-surface');
    expect(screen.queryByTestId('home-door-control')).toBeNull();
    const mirror = mockSession.mirrorSession!;
    mockSession = {
      ...mockSession,
      mirrorSession: {
        ...mirror,
        currentState: { ...mirror.currentState, status: GameStatus.Completed },
      },
    };
    rerender(<LobbyPage />);
    expect(
      await screen.findByRole('button', { name: 'Close Guest Access' }),
    ).toBeVisible();
    expect(screen.getAllByTestId('home-door-control')).toHaveLength(1);
  });

  it('keeps the finished battle when the server sends the seats again', async () => {
    mockSession = baseSession('active');
    const { rerender } = render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('networked-game-surface');

    // A watcher who leaves after the end makes the server send this.
    mockSession = {
      ...mockSession,
      lobbyState: { ...lobbyState('active'), status: 'completed' },
    };
    rerender(<LobbyPage />);

    expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument();
  });

  it('shows the finished battle to a player who reloads after the end', async () => {
    window.sessionStorage.setItem(
      'mekstation.multiplayer.token.ROOM01',
      JSON.stringify({ matchId: 'match-1' }),
    );
    const answer = global.fetch;
    // The invite is gone since the launch.
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
      answer(
        String(input).includes('/api/multiplayer/invites/') ? '/gone' : input,
        init,
      ),
    ) as unknown as typeof fetch;
    mockSession = {
      ...baseSession('active'),
      lobbyState: { ...lobbyState('active'), status: 'completed' },
    };
    render(<LobbyPage />);
    await unlockVault();

    expect(
      await screen.findByTestId('networked-game-surface'),
    ).toBeInTheDocument();
  });

  it("carries the client's rebuild signal all the way to the match controls", async () => {
    // The link the seam exists for (umbrella 19.2, 3b-i): the page is
    // what joins the client binding's `projectionSignal` to the surface
    // that gates on it. A row that stopped at the surface would pass
    // with this prop dropped from the page - which is exactly how the
    // reserved posture stayed unreachable for as long as it did.
    mockSession = {
      ...baseSession('active'),
      projectionSignal: 'PROJECTION_REBUILDING',
    };
    render(<LobbyPage />);
    await unlockVault();

    const side = await openBattleMenu();
    const concede = within(side).getByTestId('concede-button');
    expect(concede).toBeVisible();
    expect(concede).toBeDisabled();
    const description = document.getElementById(
      concede.getAttribute('aria-describedby') as string,
    );
    expect(description?.textContent).toContain('rebuilt from authoritative');
  });

  it('asks for the password again when the server refuses the sign-in', async () => {
    mockSession = baseSession('lobby');
    const page = render(<LobbyPage />);
    await unlockVault();
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      closedInfo: { code: 'SIGN_IN_REFUSED', reason: 'refused' },
    };
    page.rerender(<LobbyPage />);

    expect(
      await screen.findByText(/The server did not accept your sign-in/),
    ).toBeVisible();
    expect(screen.getByLabelText('Vault Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
  });

  it('returns an expired restored credential to the vault prompt while retaining the match route', async () => {
    const expiredWireToken = wireToken('2026-05-19T00:00:01.000Z');
    const expiredToken = decodeTokenFromWire(expiredWireToken);
    if (!expiredToken) throw new Error('expired test token did not decode');
    window.sessionStorage.setItem(
      'mekstation.multiplayer.token.ROOM01',
      JSON.stringify({
        state: {
          wireToken: expiredWireToken,
          token: expiredToken,
          displayName: 'Host',
        },
        matchId: 'match-1',
      }),
    );
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      lobbyState: null,
      closedInfo: {
        code: 'SIGN_IN_EXPIRED',
        reason: 'Your sign-in has expired.',
      },
    };

    render(<LobbyPage />);

    await waitFor(() =>
      expect(screen.getByLabelText('Vault Password')).toBeInTheDocument(),
    );
    expect(screen.getByText(/Your sign-in has expired/)).toBeVisible();
    expect(
      window.sessionStorage.getItem('mekstation.multiplayer.token.ROOM01'),
    ).toBe(JSON.stringify({ matchId: 'match-1' }));
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
    expect(mockReload).not.toHaveBeenCalled();
  });

  it.each(['joining', 'lobby', 'active'] as const)(
    'keeps the page and the sign-in while it reconnects (%s), and the button tries at once',
    async (stage) => {
      const reconnectNow = jest.fn();
      const base = baseSession(stage === 'active' ? 'active' : 'lobby');
      mockSession = {
        ...base,
        status: 'connecting',
        lobbyState: stage === 'joining' ? null : base.lobbyState,
        clientLifecycle: reconnecting,
        reconnectNow,
      };
      render(<LobbyPage />);
      await unlockVault();
      const reconnect = await screen.findByRole('button', {
        name: 'Reconnect',
      });
      expect(reconnect).toBeEnabled();
      fireEvent.click(reconnect);
      expect(reconnectNow).toHaveBeenCalledTimes(1);
      expect(mockReload).not.toHaveBeenCalled();
      expect(screen.queryByTestId('match-closed-panel')).toBeNull();
    },
  );

  const TRYING = 'The server could not load this match. Trying again...';
  const DAMAGED =
    'The record of this match is damaged, so the server cannot open it. If it is repaired, the match opens here.';
  it.each([
    ['joining', 'retrying', TRYING],
    ['lobby', 'retrying', TRYING],
    ['active', 'retrying', TRYING],
    ['joining', 'damaged', DAMAGED],
    ['active', 'damaged', DAMAGED],
  ] as const)(
    'says at once that the server could not load the match (%s, %s), with a way out',
    async (stage, loadFailed, text) => {
      const base = baseSession(stage === 'active' ? 'active' : 'lobby');
      mockSession = {
        ...base,
        status: 'connecting',
        lobbyState: stage === 'joining' ? null : base.lobbyState,
        mirrorSession: null,
        clientLifecycle: { ...reconnecting, loadFailed },
      };
      render(<LobbyPage />);
      await unlockVault();
      expect(await screen.findByText(text)).toBeVisible();
      expect(screen.queryByText('Joining lobby...')).toBeNull();
      expect(
        screen.getAllByRole('link', { name: 'Back to Multiplayer' })[0],
      ).toHaveAttribute('href', '/multiplayer');
    },
  );

  it('opens a running battle by its id, which no invite names any more', async () => {
    mockRoom = '3f0c1b52-6f7e-4a53-9d0e-0a4b6b1f7c11';
    mockSession = baseSession('active');
    try {
      render(<LobbyPage />);
      expect(screen.queryByText(mockRoom)).toBeNull();
      await unlockVault();
      const side = await openBattleMenu();
      expect(
        within(side).getByTestId('lobby-match-header'),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Room code/)).toBeNull();
      expect(jest.mocked(global.fetch).mock.calls.flat().join()).not.toContain(
        '/invites/',
      );
    } finally {
      mockRoom = 'ROOM01';
    }
  });

  it('says so when the lobby is no longer on the server', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      lobbyState: null,
      closedInfo: { code: 'UNKNOWN_MATCH', reason: 'unknown-match' },
    };
    render(<LobbyPage />);
    await unlockVault();
    expect(
      await screen.findByTestId('multiplayer-lobby-closed'),
    ).toHaveTextContent('This lobby is no longer on the server.');
  });

  it.each([
    [404, 'Room Code Not Found or Expired', 0],
    [500, 'Could Not Open the Lobby', 1],
  ])('after a %s for the invite says "%s"', async (status, title, tryAgain) => {
    // The Multiplayer page keeps the sign-in before it opens a lobby.
    const key = 'mekstation.multiplayer.token.ROOM01';
    window.sessionStorage.setItem(
      key,
      JSON.stringify({
        state: {
          wireToken: 'wire',
          token: { playerId: 'p1' },
          displayName: 'Hana',
        },
        matchId: null,
      }),
    );
    global.fetch = jest.fn(async () => ({
      ok: false,
      status,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    render(<LobbyPage />);
    expect(
      await screen.findByRole('heading', { name: title }),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Try Again' })).toHaveLength(
      tryAgain,
    );
    // An expired room code in a new tab says nothing about whether a
    // signed-in player can still return through the match browser.
    const findBattle = screen.queryByRole('link', { name: 'Find My Battle' });
    if (status === 404) {
      expect(findBattle).toHaveAttribute('href', '/multiplayer');
      expect(screen.getByText(/Already playing\?/)).toHaveTextContent(
        /Sign in if asked.+Return or Resume Battle/,
      );
    } else {
      expect(findBattle).not.toBeInTheDocument();
    }
    expect(window.sessionStorage.getItem(key)).toBeNull();
  });

  it('asks for the invite again on Try Again, without a page reload', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ matchId: 'match-1', status: 'lobby' }),
      });
    render(<LobbyPage />);
    expect(
      await screen.findByText(
        'The invite could not be opened. Check that MekStation is running, then try again.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));

    expect(await screen.findByLabelText('Vault Password')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the active-invite 404 fallback on the preserved match route after credential clearing', async () => {
    window.sessionStorage.setItem(
      'mekstation.multiplayer.token.ROOM01',
      JSON.stringify({ matchId: 'match-1' }),
    );
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Invite code not found or expired' }),
    })) as unknown as typeof fetch;
    mockSession = baseSession('lobby');

    render(<LobbyPage />);

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.getByLabelText('Vault Password')).toBeInTheDocument();
    expect(
      screen.queryByText(/room code not found or expired/i),
    ).not.toBeInTheDocument();
  });

  it('asks for the invite once, and after a reload of the running match no more', async () => {
    const invites = () =>
      jest
        .mocked(global.fetch)
        .mock.calls.filter(([url]) => String(url).includes('/invites/')).length;
    mockSession = baseSession('active');
    const first = render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('networked-game-surface');
    expect(invites()).toBe(1);
    first.unmount();
    render(<LobbyPage />);
    expect(
      await screen.findByTestId('networked-game-surface'),
    ).toBeInTheDocument();
    expect(invites()).toBe(1);
  });

  it('reports unavailable without calling the preview adapter when the head read fails', async () => {
    mockFetch(500);
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    const side = await openBattleMenu();
    const previewBtn = within(side).getByTestId(
      'networked-gm-rewind-preview-btn',
    );
    await act(async () => {
      fireEvent.click(previewBtn);
    });

    expect(await screen.findByTestId('gm-rewind-refusal')).toHaveTextContent(
      /could not answer/i,
    );
    expect(global.fetch).toHaveBeenCalledWith('/api/matches/match-1/head', {
      method: 'GET',
      headers: { Authorization: `Bearer ${wireToken()}` },
    });
    expect(mockedPreviewGmCombatRewind).not.toHaveBeenCalled();
  });

  it('confirm adapter receives the same body the preview adapter was asked with', async () => {
    mockedPreviewGmCombatRewind.mockResolvedValue({
      kind: 'preview',
      matchId: 'match-1',
      targetRevision: 4,
      priorHead: { branchId: 'main', revision: 5, effectiveGeneration: 1 },
      changedViewerIds: ['pid_host'],
      entries: [],
    });
    mockedCommitGmCombatRewind.mockResolvedValue({
      kind: 'committed',
      matchId: 'match-1',
      activatedBranchId: 'candidate-1',
      priorBranchId: 'main',
      effectiveGeneration: 2,
      invalidations: [],
    });
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    const side = await openBattleMenu();
    const previewBtn = within(side).getByTestId(
      'networked-gm-rewind-preview-btn',
    );
    await act(async () => {
      fireEvent.click(previewBtn);
    });
    const confirm = await screen.findByTestId('gm-rewind-confirm');
    await waitFor(() => expect(confirm).toBeEnabled());
    await act(async () => {
      fireEvent.click(confirm);
    });

    expect(mockedPreviewGmCombatRewind).toHaveBeenCalledTimes(1);
    expect(mockedPreviewGmCombatRewind.mock.calls[0]?.[0]).toStrictEqual({
      matchId: 'match-1',
      wireToken: wireToken(),
      targetRevision: 4,
      expectedBranchId: 'main',
      expectedRevision: 5,
      expectedDigest: HEAD_DIGEST,
      expectedGeneration: 1,
    });
    expect(mockedCommitGmCombatRewind).toHaveBeenCalledTimes(1);
    expect(mockedCommitGmCombatRewind.mock.calls[0]?.[0]).toStrictEqual({
      ...mockedPreviewGmCombatRewind.mock.calls[0]?.[0],
      reason: '',
    });
  });
});

describe('a friend returning at the home door', () => {
  const identity = '/api/door/identity';
  const readSeat = jest.fn();

  beforeEach(() => {
    window.sessionStorage.clear();
    document.cookie = 'mekstation_door=1; Path=/';
    rememberSignIn('Hana');
    mockSession = {
      ...baseSession('active'),
      status: 'connecting',
      clientLifecycle: reconnecting,
    };
    mockFetch();
    const other = global.fetch;
    readSeat.mockReset().mockResolvedValue({ ok: false, status: 403 });
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
      input === identity ? readSeat(init) : other(input, init),
    );
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it('says what works after a refused socket and clears it when the socket returns', async () => {
    const { rerender } = render(<LobbyPage />);
    expect(
      await screen.findByRole('heading', { name: 'Join Again' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        /another game open, or your seat may be on another device/,
      ),
    ).toBeVisible();
    expect(screen.getByText(/code can’t restore your seat/)).toBeVisible();
    const enter = screen.getByRole('link', { name: 'Ask to Join' });
    expect(enter).toHaveClass('bg-accent');
    expect(readSeat).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST' }),
    );
    expect(enter).toHaveAttribute('href', '/?game=match-1');
    expect(screen.queryByText(/Reconnecting/)).toBeNull();
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    mockSession = baseSession('active');
    rerender(<LobbyPage />);
    expect(await screen.findByTestId('networked-game-surface')).toBeVisible();
    expect(screen.queryByText('Join Again')).toBeNull();
  });

  it('offers a new place, not the old seat, while the game is a lobby', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'connecting',
      clientLifecycle: reconnecting,
    };
    render(<LobbyPage />);
    expect(
      await screen.findByRole('heading', { name: 'Join Again' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        /Ask to Join.*invitation code works only while the lobby/,
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Back to Join Options' }),
    ).toHaveAttribute('href', '/?game=match-1');
  });

  it.each(['refused', 'unreachable'] as const)(
    'stops asking a %s door once the battle is over, and keeps the result',
    async (answer) => {
      jest.useFakeTimers();
      try {
        if (answer === 'unreachable')
          readSeat.mockRejectedValue(new Error('offline'));
        const active = baseSession('active');
        const mirror = active.mirrorSession!;
        mockSession = {
          ...active,
          status: 'connecting',
          clientLifecycle: reconnecting,
          lobbyState: { ...active.lobbyState!, status: 'completed' },
          mirrorSession: {
            ...mirror,
            currentState: {
              ...mirror.currentState,
              status: GameStatus.Completed,
            },
          },
        };
        render(<LobbyPage />);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS * 2);
        });
        // Without an address the hook closes its socket and keeps the board.
        expect(mockUseSession.mock.lastCall?.[0]).toBeNull();
        expect(screen.getByTestId('networked-game-surface')).toBeVisible();
        expect(
          screen.queryByText(/Reconnecting|connection was lost/i),
        ).toBeNull();
        const asked = readSeat.mock.calls.length;
        await act(async () => {
          await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS * 4);
        });
        expect(readSeat).toHaveBeenCalledTimes(asked);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each([
    ['refused', null, 'closed'],
    ['unreachable', expect.any(String), 'connecting'],
  ] as const)(
    'shows a finished battle without its result as over, not as live (%s)',
    async (answer, address, status) => {
      jest.useFakeTimers();
      try {
        if (answer === 'unreachable')
          readSeat.mockRejectedValue(new Error('offline'));
        const active = baseSession('active');
        mockSession = {
          ...active,
          status: 'connecting',
          clientLifecycle: reconnecting,
          lobbyState: { ...active.lobbyState!, status: 'completed' },
        };
        render(<LobbyPage />);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS * 2);
        });
        // Only a refusal ends the wait for the result.
        expect(mockUseSession.mock.lastCall?.[0]).toEqual(address);
        expect(screen.queryByTestId('match-closed-panel') !== null).toBe(
          status === 'closed',
        );
        if (status === 'closed') {
          expect(
            screen.getByText(/result did not reach this page/),
          ).toBeVisible();
          expect(
            screen.queryByRole('button', { name: /End Phase/ }),
          ).toBeNull();
        }
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('does not treat an unreachable host as a refusal', async () => {
    readSeat.mockRejectedValue(new Error('offline'));
    render(<LobbyPage />);
    await waitFor(() => expect(readSeat).toHaveBeenCalled());
    expect(await screen.findByTestId('networked-game-surface')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Ask to Join' })).toBeNull();
    expect(readMultiplayerToken(mockRoom)?.matchId).toBe('match-1');
  });

  it('keeps looking after a long hidden outage, even if the marker cookie expires', async () => {
    jest.useFakeTimers();
    const hidden = jest
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    try {
      readSeat.mockRejectedValue(new Error('offline'));
      const { rerender } = render(<LobbyPage />);
      await screen.findByTestId('networked-game-surface');
      document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.queryByText(/Reconnecting/)).toBeNull();
      expect(screen.getByText(/reconnect automatically/)).toBeVisible();
      expect(
        screen.getByRole('heading', { name: 'Waiting for the Host' }),
      ).toBeVisible();
      expect(screen.getByText(/ask to join again/)).toBeVisible();
      const enter = screen.getByRole('link', { name: 'Ask to Join' });
      expect(enter).toHaveClass('bg-transparent');
      expect(enter).toHaveAttribute('href', '/?game=match-1');
      expect(readSeat.mock.calls.length).toBeGreaterThan(1);
      mockSession = baseSession('active');
      rerender(<LobbyPage />);
      expect(await screen.findByTestId('networked-game-surface')).toBeVisible();
      const checks = readSeat.mock.calls.length;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });
      expect(readSeat).toHaveBeenCalledTimes(checks);
    } finally {
      hidden.mockRestore();
      jest.useRealTimers();
    }
  });

  it('takes a fresh token for the same player and match after a long sleep without asking for a password', async () => {
    mockSession = baseSession('active');
    const { rerender } = render(<LobbyPage />);
    await screen.findByTestId('networked-game-surface');
    const fresh = wireToken('2099-02-01T00:00:00.000Z');
    readSeat.mockResolvedValue({
      ok: true,
      json: async () => ({
        token: fresh,
        matchId: 'match-1',
        roomCode: 'match-1',
        displayName: 'Hana',
      }),
    });
    mockSession = {
      ...mockSession,
      status: 'closed',
      closedInfo: { code: 'SIGN_IN_EXPIRED' },
    };
    rerender(<LobbyPage />);
    await waitFor(() =>
      expect(readMultiplayerToken(mockRoom)?.state.wireToken).toBe(fresh),
    );
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
  });

  it.each([
    ['another game', 'match-2', PLAYER_ID],
    ['another player', 'match-1', 'pid_guest'],
  ])(
    'does not switch to %s when the host reopens',
    async (_, matchId, playerId) => {
      readSeat.mockResolvedValue({
        ok: true,
        json: async () => ({
          token: wireToken(undefined, playerId),
          matchId,
          roomCode: 'OTHER',
          displayName: 'Hana',
        }),
      });
      render(<LobbyPage />);
      expect(
        await screen.findByRole('heading', { name: 'Join Again' }),
      ).toBeVisible();
      expect(readMultiplayerToken(mockRoom)?.matchId).toBe('match-1');
      expect(readMultiplayerToken('OTHER')).toBeNull();
    },
  );

  it.each([false, true])(
    'keeps one guest exit by the result through closure (page marker expired: %s)',
    async (expired) => {
      const active = baseSession('active');
      const game = buildMirror(true);
      mockSession = {
        ...active,
        mirrorSession: game.mirror,
        mirrorEvents: game.events,
      };
      const { rerender } = render(<LobbyPage />);
      await screen.findByTestId('networked-game-surface');
      if (expired) document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
      const events = [
        ...game.events,
        createGameEndedEvent(
          game.mirror!.id,
          game.events.at(-1)!.sequence + 1,
          1,
          game.mirror!.currentState.phase,
          GameSide.Player,
          'concede',
        ),
      ];
      mockSession = {
        ...active,
        lobbyState: { ...active.lobbyState!, status: 'completed' },
        mirrorSession: buildMirrorSession(events),
        mirrorEvents: events,
      };
      const expectExit = () => {
        const result = screen.getByTestId('match-result');
        const exit = screen.getByText('You can close this tab.');
        expect(result).toContainElement(exit);
        expect(exit).toBeVisible();
        expect(screen.queryByRole('link', { name: 'Watch Replay' })).toBeNull();
        expect(
          screen.queryByRole('link', { name: 'Back to Multiplayer' }),
        ).toBeNull();
      };
      rerender(<LobbyPage />);
      expectExit();
      fireEvent.click(screen.getByTestId('compact-menu'));
      fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
      const menu = screen.getByTestId('networked-surface-side');
      expect(within(menu).queryByText('You can close this tab.')).toBeNull();
      expect(
        within(menu).queryByRole('link', { name: 'Back to Multiplayer' }),
      ).toBeNull();
      mockSession = {
        ...mockSession,
        status: 'closed',
        closedInfo: { reason: 'Match closed' },
      };
      rerender(<LobbyPage />);
      expectExit();
    },
  );

  it('lets a guest close the finished game without a link back to the same board', async () => {
    const active = baseSession('active');
    const mirror = active.mirrorSession!;
    mockSession = {
      ...active,
      mirrorSession: {
        ...mirror,
        currentState: { ...mirror.currentState, status: GameStatus.Completed },
      },
    };
    const { rerender } = render(<LobbyPage />);
    const menu = await openBattleMenu();
    expect(within(menu).getByText('You can close this tab.')).toBeVisible();
    expect(
      within(menu).queryByRole('link', { name: 'Back to Multiplayer' }),
    ).toBeNull();
    mockSession = {
      ...mockSession,
      status: 'closed',
      closedInfo: { reason: 'Match closed' },
    };
    rerender(<LobbyPage />);
    expect(screen.getByTestId('match-closed-panel')).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Back to Multiplayer' }),
    ).toBeNull();
    expect(screen.getByText('You can close this tab.')).toBeVisible();
  });

  it('gives a guest of an ended lobby a way back through the door', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      closedInfo: { code: 'UNKNOWN_MATCH', reason: 'unknown-match' },
    };
    render(<LobbyPage />);
    expect(
      await screen.findByRole('heading', { name: 'Lobby Ended' }),
    ).toBeVisible();
    expect(
      screen.getByText(/Wait for the host to open a new lobby/),
    ).toBeVisible();
    const retry = screen.getByRole('link', { name: 'Retry Joining' });
    expect(retry).toHaveAttribute('href', '/?game=match-1');
    expect(retry).toHaveClass('bg-transparent');
    expect(screen.queryByText(/Create a match or join another one/)).toBeNull();
    expect(screen.queryByText('Back to Multiplayer')).toBeNull();
  });
});

describe('Multiplayer lobby page — going away', () => {
  beforeEach(() => {
    mockFetch();
    mockPush.mockClear();
    window.sessionStorage.clear();
  });

  const openLobby = async (
    change: Partial<IUseMultiplayerSessionResult>,
  ): Promise<void> => {
    mockSession = { ...baseSession('lobby'), status: 'ready', ...change };
    render(<LobbyPage />);
    await unlockVault();
  };

  it('ends the lobby on the server and shows a refusal', async () => {
    await openLobby({});
    fireEvent.click(
      await screen.findByRole('button', { name: 'Lobby Actions' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'End Lobby' }));
    const dialog = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'End Lobby' }),
      );
    });
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/multiplayer/matches/match-1',
      { method: 'DELETE', headers: { Authorization: `Bearer ${wireToken()}` } },
    );
    // The fake server answers 404: the reason shows and nobody is moved.
    expect(dialog).toHaveTextContent('The lobby could not be ended.');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('gives up the seat when a guest leaves', async () => {
    const lobby = lobbyState('lobby');
    await openLobby({ lobbyState: { ...lobby, hostPlayerId: 'someone-else' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Leave Lobby' }));
    const own = lobby.seats.find(
      (seat) => seat.occupant?.playerId === PLAYER_ID,
    );
    expect(mockSession.sendIntent).toHaveBeenCalledWith({
      kind: 'LeaveSeat',
      slotId: own?.slotId,
    });
    expect(mockPush).toHaveBeenCalledWith('/multiplayer');
  });

  it('gives up every seat of a guest who brings two units', async () => {
    const lobby = lobbyState('lobby');
    const occupant = { playerId: PLAYER_ID, displayName: 'Guest' };
    await openLobby({
      lobbyState: {
        ...lobby,
        hostPlayerId: 'someone-else',
        seats: lobby.seats.map((seat) => ({ ...seat, occupant })),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Leave Lobby' }));
    expect(lobby.seats).toHaveLength(2);
    for (const { slotId } of lobby.seats)
      expect(mockSession.sendIntent).toHaveBeenCalledWith({
        kind: 'LeaveSeat',
        slotId,
      });
  });

  it('says so when the host ended the lobby', async () => {
    await openLobby({
      status: 'closed',
      closedInfo: { reason: 'Match closed' },
    });
    expect(
      await screen.findByTestId('multiplayer-lobby-closed'),
    ).toHaveTextContent('The host ended this lobby');
  });

  it('switches every control off while the connection is down', async () => {
    await openLobby({ status: 'connecting' });
    expect(await screen.findByText(/Connecting again/)).toBeVisible();
    expect(screen.getByRole('button', { name: /Ready$/ })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Lobby Actions' }),
    ).toBeDisabled();
  });
});

describe('Multiplayer lobby page — playing-area width', () => {
  beforeEach(() => {
    mockFetch();
    window.sessionStorage.clear();
  });

  it('keeps the narrow lobby column before the match starts', async () => {
    mockSession = baseSession('lobby');
    render(<LobbyPage />);
    await unlockVault();
    const page = await screen.findByTestId('multiplayer-lobby-page');
    expect(page).toHaveAttribute('data-layout', 'lobby');
    expect(page.className).toContain('max-w-4xl');
  });
});

describe('Multiplayer lobby page — in-match header', () => {
  const hostedWarning = 'Hosted matches may stop before the battle ends.';

  beforeEach(() => {
    mockFetch();
    window.sessionStorage.clear();
  });

  it('keeps the full preview warning and plain header before the match', async () => {
    mockSession = baseSession('lobby');
    render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('multiplayer-lobby-page');
    expect(screen.queryByTestId('lobby-match-header')).toBeNull();
    expect(screen.getByText(hostedWarning)).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Back to Multiplayer' }),
    ).toHaveAttribute('href', '/multiplayer');
  });

  it('moves hub link, preview notice and room code into Match Details once live', async () => {
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('networked-game-surface');

    // Ordinary play shows the board: no header and no visible warning.
    expect(screen.queryByTestId('lobby-match-header')).toBeNull();
    expect(screen.queryByText(hostedWarning)).toBeNull();

    const side = await openBattleMenu();
    const header = within(side).getByTestId('lobby-match-header');
    expect(header).toBeVisible();

    const link = within(side).getByRole('link', {
      name: 'Back to Multiplayer',
    });
    expect(link).toHaveAttribute('href', '/multiplayer');
    expect(header).toContainElement(link);

    // The preview status stays visible; its warning sentence is disclosed on
    // demand and is the summary's accessible description while collapsed.
    const summary = header.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(summary).toHaveTextContent('Preview');
    expect(summary).toBeVisible();
    expect(summary).toHaveAccessibleDescription(hostedWarning);
    const details = summary?.closest('details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent(hostedWarning);

    const code = within(side).getByLabelText('Local room code ROOM01');
    expect(code).toHaveTextContent('Local Room Code ROOM01');
    expect(code).toBeVisible();
    expect(header).toContainElement(code);
  });

  it('hides Match Details at launch and reopens them after closing', async () => {
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('networked-game-surface');

    await openBattleMenu();
    fireEvent.click(screen.getByTestId('compact-panel-close'));
    expect(screen.queryByTestId('networked-surface-side')).toBeNull();

    const side = await openBattleMenu();
    expect(
      within(side).getByRole('link', { name: 'Back to Multiplayer' }),
    ).toBeVisible();
    expect(within(side).getByTestId('concede-button')).toBeVisible();
  });

  it.each([
    ['connecting', null],
    ['closed', { code: 'CLOSED' }],
  ] as const)(
    'keeps a direct header while the live session is %s',
    async (status, closedInfo) => {
      mockSession = {
        ...baseSession('active'),
        status,
        mirrorSession: null,
        closedInfo,
      } as IUseMultiplayerSessionResult;
      render(<LobbyPage />);
      await unlockVault();
      const header = await screen.findByTestId('lobby-match-header');
      expect(header).toBeVisible();
      expect(screen.queryByTestId('networked-surface-side')).toBeNull();
      expect(
        screen.getByTestId(
          status === 'closed' ? 'match-closed-panel' : 'networked-game-loading',
        ),
      ).toBeVisible();
      expect(
        within(header).getByRole('link', { name: 'Back to Multiplayer' }),
      ).toHaveAttribute('href', '/multiplayer');
      expect(
        within(header).getByLabelText('Local room code ROOM01'),
      ).toBeVisible();
    },
  );
});

describe('Multiplayer lobby page — immersive match viewport', () => {
  let claims: number;
  let releases: number;
  const controller: IBattleViewportController = {
    acquire: () => {
      claims += 1;
      return () => {
        releases += 1;
      };
    },
  };

  function renderInLayout(): ReturnType<typeof render> {
    return render(
      <BattleViewportContext.Provider value={controller}>
        <LobbyPage />
      </BattleViewportContext.Provider>,
    );
  }

  beforeEach(() => {
    claims = 0;
    releases = 0;
    mockSurfaceProps.length = 0;
    mockFetch();
    window.sessionStorage.clear();
  });

  it('leaves pregame navigation in place and claims nothing before the match', async () => {
    mockSession = baseSession('lobby');
    renderInLayout();
    await unlockVault();
    const page = await screen.findByTestId('multiplayer-lobby-page');
    expect(claims).toBe(0);
    expect(page.className).not.toContain('h-dvh');
    expect(screen.queryByTestId('lobby-match-surface')).toBeNull();
  });

  it('claims the battle viewport and fills it edge to edge once live', async () => {
    mockSession = baseSession('active');
    renderInLayout();
    await unlockVault();
    await screen.findByTestId('networked-game-surface');
    // The page and the battle screen on it each hold a claim.
    expect(claims - releases).toBeGreaterThan(0);

    const page = screen.getByTestId('multiplayer-lobby-page');
    const pageTokens = page.className.split(/\s+/);
    for (const token of ['flex', 'flex-col', 'h-dvh', 'min-h-0']) {
      expect(pageTokens).toContain(token);
    }
    // The frame carries no padding, safe-area inset or width cap; the
    // floating controls keep themselves clear of the device edges.
    expect(page.className).not.toContain('env(safe-area');
    for (const token of pageTokens) {
      expect(token).not.toMatch(/^(\w+:)?(p[tblrxy]?-|max-w-)/);
    }
    // The browser checks the safe area and viewport dimensions in CSS pixels.
    expect(
      screen.getByTestId('compact-menu').closest('[data-map-fit-inset]'),
    ).not.toBeNull();

    // In ordinary play the header lives only inside Match Details.
    expect(screen.queryByTestId('lobby-match-header')).toBeNull();
    const side = await openBattleMenu();
    expect(side).toContainElement(screen.getByTestId('lobby-match-header'));
    expect(
      within(side).getByRole('link', { name: 'Back to Multiplayer' }),
    ).toHaveAttribute('href', '/multiplayer');

    const slot = screen.getByTestId('lobby-match-surface');
    expect(slot.parentElement).toBe(page);
    for (const token of ['flex', 'flex-1', 'flex-col', 'min-h-0']) {
      expect(slot.className.split(/\s+/)).toContain(token);
    }
    expect(slot).toContainElement(screen.getByTestId('networked-game-surface'));
    expect(mockSurfaceProps[mockSurfaceProps.length - 1].fitViewport).toBe(
      true,
    );
  });

  it('announces a session error once with the battle recovery controls', async () => {
    const reconnectNow = jest.fn();
    mockSession = {
      ...baseSession('active'),
      status: 'connecting',
      clientLifecycle: reconnecting,
      reconnectNow,
      error: { code: 'NET', reason: 'Socket dropped' },
    } as IUseMultiplayerSessionResult;
    renderInLayout();
    await unlockVault();
    await screen.findByTestId('networked-game-surface');
    const recovery = screen
      .getByText('Socket dropped')
      .closest<HTMLElement>('[data-battle-message="recovery"]');
    expect(screen.getByTestId('networked-game-surface')).toContainElement(
      recovery,
    );
    const reconnect = screen.getByRole('button', { name: 'Reconnect' });
    expect(recovery).toContainElement(reconnect);
    fireEvent.click(reconnect);
    expect(reconnectNow).toHaveBeenCalledTimes(1);
  });
});

describe('Multiplayer lobby page — a dropped player during a battle', () => {
  beforeEach(() => {
    mockFetch();
    window.sessionStorage.clear();
  });

  function paused(hostPlayerId: string): IUseMultiplayerSessionResult {
    const active = baseSession('active');
    return {
      ...active,
      status: 'paused',
      lobbyState: { ...lobbyState('active'), hostPlayerId },
      pausedInfo: {
        reason: 'peer-pending',
        pendingSlots: ['bravo-1'],
        graceRemainingMs: 0,
        pendingExpiresAtMs: null,
      },
    };
  }

  async function forgetGuest(rejected = false) {
    const server = global.fetch;
    let forgotten = false;
    let finish!: () => void;
    const reply = new Promise<void>((resolve) => {
      finish = resolve;
    });
    global.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) !== '/api/multiplayer/home-door')
          return server(input, init);
        if (init?.method === 'POST') {
          forgotten = !rejected;
          await reply;
          if (rejected)
            return {
              ok: false,
              json: async () => ({ error: 'Could not save the change.' }),
            } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            addresses: [],
            status: {
              open: true,
              url: 'http://192.168.1.20:3816',
              code: 'ABCDEFGH',
              matchId: 'match-1',
              guests: [
                {
                  displayName: 'Guest',
                  playerId: 'pid_guest',
                  connected: !forgotten,
                },
              ],
              designs: [],
              devices: forgotten
                ? []
                : [
                    {
                      deviceId: 'phone',
                      kind: 'browser',
                      displayName: 'Guest',
                    },
                  ],
            },
          }),
        } as Response;
      },
    ) as typeof fetch;
    mockSession = baseSession('active');
    const { rerender } = render(<LobbyPage />);
    await unlockVault();
    const menu = await openBattleMenu();
    fireEvent.click(await within(menu).findByText('Remembered Devices'));
    fireEvent.click(within(menu).getByRole('button', { name: 'Forget' }));
    return {
      reply: () =>
        act(async () => {
          finish();
          await reply;
        }),
      pause: async () => {
        mockSession = paused(PLAYER_ID);
        rerender(<LobbyPage />);
        const pause = await screen.findByTestId('match-pause-overlay');
        fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
        await within(pause).findByTestId('home-door-control');
        return pause;
      },
      resume: async () => {
        mockSession = baseSession('active');
        rerender(<LobbyPage />);
        const side = await openBattleMenu();
        await within(side).findByTestId('home-door-control');
        expect(screen.queryByTestId('match-pause-overlay')).toBeNull();
      },
    };
  }

  it.each(['before', 'after'])(
    'keeps Forget success when the reply arrives %s the pause',
    async (order) => {
      const guest = await forgetGuest();
      if (order === 'before') await guest.reply();
      const pause = await guest.pause();
      expect(within(pause).getByText('Guest is away.')).toBeVisible();
      if (order === 'after') {
        expect(screen.queryByText(/Forgot a device/)).toBeNull();
        await guest.reply();
      }
      expect(
        within(pause).getByText(/Forgot a device for Guest/),
      ).toBeVisible();
      expect(within(pause).queryByTestId('home-door-device')).toBeNull();
      expect(pause).toHaveTextContent('Guest is away');
      await guest.resume();
      expect(screen.queryByText(/Forgot a device/)).toBeNull();
    },
  );

  it('does not confirm a rejected Forget on a later pause', async () => {
    const guest = await forgetGuest(true);
    await guest.reply();
    expect(screen.getByText('Could not save the change.')).toBeVisible();
    const pause = await guest.pause();
    expect(within(pause).getByText('Remembered Devices')).toBeVisible();
    expect(screen.queryByText(/Forgot a device/)).toBeNull();
  });

  it('ignores a Forget reply from before the game resumed', async () => {
    const guest = await forgetGuest();
    await guest.pause();
    await guest.resume();
    await guest.reply();
    await guest.pause();
    expect(screen.queryByText(/Forgot a device/)).toBeNull();
  });

  it('lets the only other player have the computer stand in', async () => {
    mockSession = paused(PLAYER_ID);
    render(<LobbyPage />);
    await unlockVault();

    const overlay = await screen.findByTestId('match-pause-overlay');
    fireEvent.click(
      within(overlay).getByRole('button', {
        name: 'Let The Computer Play For Guest',
      }),
    );

    expect(mockSession.sendIntent).toHaveBeenCalledWith({
      kind: 'MarkSeatAi',
      slotId: 'bravo-1',
    });
  });

  it('says it once, on the board', async () => {
    mockSession = {
      ...paused(PLAYER_ID),
      error: { code: 'MATCH_PAUSED', reason: 'Waiting for opponent' },
    };
    render(<LobbyPage />);
    await unlockVault();
    await screen.findByTestId('match-pause-overlay');
    expect(screen.queryByText(/MATCH_PAUSED/)).toBeNull();
  });

  it.each(['teammate', 'opponent'])(
    'shows the missing %s and substitute choice before closed network recovery',
    async (role) => {
      const server = global.fetch;
      global.fetch = jest.fn(async (input: RequestInfo | URL) =>
        String(input) === '/api/multiplayer/home-door'
          ? ({
              ok: true,
              json: async () => ({
                addresses: [{ name: 'eno1', address: '192.168.1.20' }],
                status: { open: false },
              }),
            } as Response)
          : server(input),
      ) as unknown as typeof fetch;
      mockSession = paused(PLAYER_ID);
      if (role === 'teammate') {
        const lobby = mockSession.lobbyState!;
        mockSession = {
          ...mockSession,
          lobbyState: {
            ...lobby,
            seats: lobby.seats.map((seat) =>
              seat.slotId === 'bravo-1' ? { ...seat, side: 'Alpha' } : seat,
            ),
          },
        };
      }
      render(<LobbyPage />);
      await unlockVault();
      const overlay = await screen.findByTestId('match-pause-overlay');
      const door = await screen.findByTestId('home-door-control');
      expect(overlay).toContainElement(door);
      expect(screen.getAllByTestId('home-door-control')).toHaveLength(1);
      expect(overlay).toHaveTextContent(/Guest is away.*Help Friends Rejoin/);
      const computer = within(overlay).getByRole('button', {
        name: 'Let The Computer Play For Guest',
      });
      expect(computer).toAppearBefore(door);
      if (role === 'teammate')
        expect(
          within(overlay).getByRole('button', { name: 'Take Over For Guest' }),
        ).toBeEnabled();
      expect(overlay).not.toHaveTextContent(/resumes next phase|No time limit/);
      expect(overlay).toHaveAccessibleName('Match Paused');
      expect(overlay).not.toHaveTextContent('Controls are disabled');
      expect(overlay).toHaveTextContent(/nobody loses/i);
      expect(door).not.toBeVisible();
      expect(within(overlay).getByText('Home Network Closed')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
      const reopen = within(door).getByRole('button', {
        name: 'Let Friends Back In',
      });
      expect(reopen).toBeVisible();
      expect(within(overlay).getByText('Guest is away')).toAppearBefore(reopen);
      expect(reopen).toHaveAttribute('data-battle-action', 'primary');
    },
  );

  it.each([false, true])(
    'keeps rejoin help in Match Details during a substitution unless a seat needs approval (pending: %s)',
    async (pending) => {
      const other = global.fetch;
      const poll = jest.fn(
        async () =>
          ({
            ok: true,
            json: async () => ({
              addresses: [{ name: 'eno1', address: '192.168.1.20' }],
              status: pending
                ? {
                    open: true,
                    matchId: 'match-1',
                    url: 'http://192.168.1.20:3816',
                    code: 'ABCDEFGH',
                    guests: [],
                    designs: [],
                    requests: [
                      {
                        requestId: 'r1',
                        displayName: 'Guest',
                        word: 'Pine',
                        kind: 'browser',
                      },
                    ],
                    awayPlayers: [
                      { playerId: 'pid_guest', displayName: 'Guest' },
                    ],
                  }
                : { open: false },
            }),
          }) as Response,
      );
      global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
        String(input) === '/api/multiplayer/home-door'
          ? poll()
          : other(input, init),
      );
      mockSession = baseSession('active');
      const mirror = mockSession.mirrorSession!;
      const { units } = mirror.currentState;
      mockSession = {
        ...mockSession,
        mirrorSession: {
          ...mirror,
          currentState: {
            ...mirror.currentState,
            units: {
              ...units,
              'opponent-1': {
                ...units['opponent-1']!,
                controllerPlayerId: 'computer',
              },
            },
          },
        },
      };
      render(<LobbyPage />);
      await unlockVault();
      await screen.findByTestId('networked-game-surface');
      await waitFor(() => expect(poll).toHaveBeenCalled());
      if (pending) {
        expect(
          await screen.findByRole('combobox', { name: 'Away Player' }),
        ).toBeVisible();
        return;
      }
      expect(screen.queryByTestId('home-door-control')).toBeNull();
      const side = await openBattleMenu();
      const door = await within(side).findByTestId('home-door-control');
      expect(door).toHaveAttribute('data-battle-section');
      expect(door).not.toHaveAttribute('data-battle-window');
      fireEvent.click(within(door).getByText('Help Friends Rejoin'));
      expect(
        within(door).getByRole('button', { name: 'Let Friends Back In' }),
      ).toBeEnabled();
      expect(screen.getAllByTestId('home-door-control')).toHaveLength(1);
    },
  );

  it('moves the open home network from the pause to the menu when they are back', async () => {
    const server = global.fetch;
    global.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/multiplayer/home-door'
        ? ({
            ok: true,
            json: async () => ({
              addresses: [{ name: 'eno1', address: '192.168.1.20' }],
              status: {
                open: true,
                url: 'http://192.168.1.20:3816',
                code: 'ABCDEFGH',
                matchId: 'match-1',
                guests: [{ displayName: 'Guest', connected: true }],
                designs: [],
              },
            }),
          } as Response)
        : server(input),
    ) as unknown as typeof fetch;
    mockSession = paused(PLAYER_ID);
    const { rerender } = render(<LobbyPage />);
    await unlockVault();
    const overlay = await screen.findByTestId('match-pause-overlay');
    fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
    const invitation = 'Invitation for Other Devices';
    fireEvent.click(await within(overlay).findByText(invitation));
    expect(within(overlay).getByText('ABCD EFGH')).toBeVisible();
    expect(screen.getAllByTestId('home-door-control')).toHaveLength(1);

    mockSession = baseSession('active');
    rerender(<LobbyPage />);
    await waitFor(() => expect(screen.queryByText('ABCD EFGH')).toBeNull());
    const side = await openBattleMenu();
    fireEvent.click(await within(side).findByText(invitation));
    expect(within(side).getByText('ABCD EFGH')).toBeVisible();
    const control = within(side).getByTestId('home-door-control');
    expect(control).toHaveAttribute('data-battle-section');
    expect(control).not.toHaveClass('bg-surface-deep');
    const stop = within(control).getByRole('button', {
      name: 'Turn Off Network',
    });
    expect(stop).toBeVisible();
    expect(stop).toHaveAttribute('data-battle-action', 'danger');
    expect(stop.textContent).toBe('');
  });

  it('asks nobody who watches', async () => {
    mockSession = paused('pid_someone_else');
    mockSession = {
      ...mockSession,
      lobbyState: {
        ...mockSession.lobbyState!,
        seats: mockSession.lobbyState!.seats.map((seat) =>
          seat.occupant?.playerId === PLAYER_ID
            ? {
                ...seat,
                occupant: { playerId: 'pid_someone_else', displayName: 'Dana' },
              }
            : seat,
        ),
      },
    };
    render(<LobbyPage />);
    await unlockVault();

    const overlay = await screen.findByTestId('match-pause-overlay');
    expect(overlay).toHaveTextContent('Dana chooses the substitute');
    expect(within(overlay).queryByRole('button', { name: /Computer/ })).toBe(
      null,
    );
  });

  it('shows who took over as host once, in the pause', async () => {
    mockSession = {
      ...paused(PLAYER_ID),
      intentError: {
        kind: IntentNoticeKind.HostChanged,
        reason: 'Guest is now the host.',
      },
    };
    render(<LobbyPage />);
    await unlockVault();

    const overlay = await screen.findByTestId('match-pause-overlay');
    expect(
      within(overlay)
        .getByText('Guest is now the host.')
        .closest('[role="status"]'),
    ).not.toBeNull();
    expect(screen.getAllByText('Guest is now the host.')).toHaveLength(1);
  });
});

describe('Multiplayer lobby page — another room code in the same page', () => {
  let answer: (match: { matchId: string } | null) => void;
  const invites = (room: string) =>
    jest
      .mocked(global.fetch)
      .mock.calls.filter(([url]) => String(url).endsWith(`/invites/${room}`))
      .length;
  const settle = () => act(async () => undefined);

  /** ROOM01 is match-1, whose battle runs. ROOM02 waits for `answer`. */
  beforeEach(() => {
    window.sessionStorage.clear();
    mockFetch();
    const others = global.fetch;
    const second = new Promise<Response>((resolve) => {
      answer = (match) =>
        resolve({
          ok: match !== null,
          status: match ? 200 : 404,
          json: async () => ({ ...match, status: 'lobby' }),
        } as Response);
    });
    global.fetch = jest.fn((...request: Parameters<typeof fetch>) =>
      String(request[0]).endsWith('/invites/ROOM02')
        ? second
        : others(...request),
    );
    mockUseSession.mockImplementation((_url, matchId) =>
      matchId === 'match-1'
        ? baseSession('active')
        : { ...baseSession('lobby'), status: 'connecting', lobbyState: null },
    );
    rememberSignIn();
  });

  afterEach(() => {
    mockRoom = 'ROOM01';
    mockUseSession.mockImplementation(() => mockSession);
    window.sessionStorage.clear();
  });

  async function moveToSecondRoom() {
    const page = render(<LobbyPage />);
    await screen.findByTestId('compact-menu');
    expect(readLaunchedMatchId('ROOM01')).toBe('match-1');
    mockRoom = 'ROOM02';
    page.rerender(<LobbyPage />);
    await settle();
    return page;
  }

  it('keeps the match of the first room out of the second', async () => {
    await moveToSecondRoom();
    expect(readMultiplayerMatchId('ROOM02')).toBeNull();
    expect(readLaunchedMatchId('ROOM02')).toBeNull();
    expect(screen.queryByTestId('compact-menu')).toBeNull();

    await act(async () => answer({ matchId: 'match-2' }));
    await unlockVault();
    await waitFor(() =>
      expect(readMultiplayerMatchId('ROOM02')).toBe('match-2'),
    );
    expect(mockUseSession.mock.lastCall?.[1]).toBe('match-2');
    expect(readMultiplayerMatchId('ROOM01')).toBe('match-1');
    expect(readLaunchedMatchId('ROOM02')).toBeNull();
  });

  it('says that the second room is gone instead of opening the first', async () => {
    await moveToSecondRoom();
    await act(async () => answer(null));
    expect(
      await screen.findByText('Room Code Not Found or Expired'),
    ).toBeVisible();
    expect(screen.queryByTestId('compact-menu')).toBeNull();
  });

  it('returns to the first room with its own sign-in', async () => {
    const page = await moveToSecondRoom();
    mockRoom = 'ROOM01';
    page.rerender(<LobbyPage />);
    await screen.findByTestId('compact-menu');
    await act(async () => answer({ matchId: 'match-2' }));
    expect(readMultiplayerMatchId('ROOM01')).toBe('match-1');
    expect(mockUseSession.mock.lastCall?.[1]).toBe('match-1');
  });

  it('asks for the invite once while the code stays the same', async () => {
    mockUseSession.mockImplementation(() => baseSession('lobby'));
    const page = render(<LobbyPage />);
    await screen.findByTestId('multiplayer-lobby-page');
    page.rerender(<LobbyPage />);
    await settle();
    expect(invites('ROOM01')).toBe(1);
  });
});
