/**
 * Multiplayer lobby page — game-surface integration test.
 *
 * Per `complete-multiplayer-game-surface` task 7.3: the page renders the
 * lobby panel while `status === 'lobby'` and the networked game surface
 * once the lobby flips to `status === 'active'`.
 *
 * Lives under `src/__tests__/pages/` (not `src/pages/__tests__/`) so the
 * Next.js route validator does not treat the spec as a broken route.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { IUseMultiplayerSessionResult } from '@/hooks/useMultiplayerSession';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { commitGmCombatRewind } from '@/lib/multiplayer/client/commitGmCombatRewind';
import { previewGmCombatRewind } from '@/lib/multiplayer/client/previewGmCombatRewind';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  decodeTokenFromWire,
  encodeTokenForWire,
} from '@/types/multiplayer/Player';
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
  default: ({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) => <a href={href}>{children}</a>,
}));

const mockReload = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { roomCode: 'ROOM01' }, reload: mockReload }),
}));

// The networked game surface needs only the hook's contract — the hook
// itself is exercised by its own suite. A mutable holder lets each test
// swap the lobby status before render.
let mockSession: IUseMultiplayerSessionResult;
jest.mock('@/hooks/useMultiplayerSession', () => ({
  useMultiplayerSession: () => mockSession,
}));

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

function wireToken(expiresAt = '2099-01-01T00:00:00.000Z'): string {
  return encodeTokenForWire({
    playerId: PLAYER_ID,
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

function buildMirror() {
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
    { id: 'match-1', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session);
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
    events: [],
    error: null,
    sendIntent: jest.fn(),
    lastSeq: -1,
    mirrorSession: status === 'active' ? mirror : null,
    mirrorEvents: status === 'active' ? events : [],
    mirrorBlocked: null,
    sendGameIntent: jest.fn(() => true),
    intentError: null,
    clearIntentError: jest.fn(),
    pausedInfo: null,
    closedInfo: null,
    projectionSignal: null,
  };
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
 * "Connect to lobby", wait for the token mint to resolve.
 */
async function unlockVault(): Promise<void> {
  await waitFor(() =>
    expect(screen.getByText('Unlock vault')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByPlaceholderText('Vault password'), {
    target: { value: 'hunter2' },
  });
  await act(async () => {
    fireEvent.click(screen.getByText('Connect to lobby'));
  });
}

// =============================================================================
// Tests
// =============================================================================

describe('Multiplayer lobby page — surface swap on status', () => {
  it('shows a terminal Reload action instead of Joining for an unsupported reader', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'reload-required',
      lobbyState: null,
      error: {
        code: 'reload-required',
        reason: 'reload-required: Reload this tab to join this match.',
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
    mockFetch();
    // The page persists the minted identity per room code (umbrella
    // 6.4's cold-reload resume), so a prior test's mint would skip this
    // test's Unlock-vault prompt. Each test starts identity-less.
    window.sessionStorage.clear();
    mockedPreviewGmCombatRewind.mockReset();
    mockedPreviewGmCombatRewind.mockResolvedValue({ kind: 'unavailable' });
    mockedCommitGmCombatRewind.mockReset();
  });

  it('renders the lobby panel while status is lobby', async () => {
    mockSession = baseSession('lobby');
    render(<LobbyPage />);
    await unlockVault();

    // The lobby panel is shown; the game surface is NOT mounted.
    await waitFor(() =>
      expect(
        screen.queryByTestId('networked-game-surface'),
      ).not.toBeInTheDocument(),
    );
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
    const links = screen.queryAllByRole('link');
    for (const link of links) {
      expect(link).not.toHaveAttribute('href', '/gameplay');
    }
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

    const concede = await screen.findByTestId('concede-button');
    expect(concede).toBeDisabled();
    const description = document.getElementById(
      concede.getAttribute('aria-describedby') as string,
    );
    expect(description?.textContent).toContain('rebuilt from authoritative');
  });

  it('renders multiplayer unavailable when the socket closes with a terminal server binding error', async () => {
    mockSession = {
      ...baseSession('lobby'),
      status: 'closed',
      lobbyState: null,
      error: {
        code: 'INTERNAL_ERROR',
        reason: 'runtime-unavailable',
      },
      closedInfo: {
        code: 'INTERNAL_ERROR',
        reason: 'runtime-unavailable',
      },
    };
    render(<LobbyPage />);
    await unlockVault();

    expect(
      await screen.findByTestId('multiplayer-unavailable-panel'),
    ).toHaveTextContent('Multiplayer unavailable');
    expect(screen.queryByText('Joining lobby...')).not.toBeInTheDocument();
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
        code: 'RECONNECT_LIMIT',
        reason: 'Unable to reconnect to multiplayer session',
      },
    };

    render(<LobbyPage />);

    await waitFor(() =>
      expect(screen.getByText('Unlock vault')).toBeInTheDocument(),
    );
    expect(
      window.sessionStorage.getItem('mekstation.multiplayer.token.ROOM01'),
    ).toBe(JSON.stringify({ matchId: 'match-1' }));
  });

  it('keeps an unexpired credential on the reconnect path after a transient terminal retry failure', async () => {
    const validWireToken = wireToken();
    const validToken = decodeTokenFromWire(validWireToken);
    if (!validToken) throw new Error('valid test token did not decode');
    window.sessionStorage.setItem(
      'mekstation.multiplayer.token.ROOM01',
      JSON.stringify({
        state: {
          wireToken: validWireToken,
          token: validToken,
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
        code: 'RECONNECT_LIMIT',
        reason: 'Unable to reconnect to multiplayer session',
      },
    };

    render(<LobbyPage />);

    expect(
      await screen.findByTestId('multiplayer-unavailable-panel'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Unlock vault')).not.toBeInTheDocument();
    expect(
      window.sessionStorage.getItem('mekstation.multiplayer.token.ROOM01'),
    ).toContain(validWireToken);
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
    expect(screen.getByText('Unlock vault')).toBeInTheDocument();
    expect(
      screen.queryByText('Invite code not found or expired'),
    ).not.toBeInTheDocument();
  });

  it('enables the host GM rewind preview once the lobby producer is bound', async () => {
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    const previewBtn = await screen.findByTestId(
      'networked-gm-rewind-preview-btn',
    );
    expect(previewBtn).toBeEnabled();
    expect(
      screen.queryByTestId('networked-gm-rewind-unavailable'),
    ).not.toBeInTheDocument();
  });

  it('mounts no rewind controls for a guest token on the active surface', async () => {
    const guestWire = encodeTokenForWire({
      playerId: 'pid_guest',
      issuedAt: '2026-05-19T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      publicKey: 'cHVibGljLWtleQ==',
      signature: 'c2lnbmF0dXJl',
    });
    const guestToken = decodeTokenFromWire(guestWire);
    if (!guestToken) throw new Error('guest test token did not decode');
    window.sessionStorage.setItem(
      'mekstation.multiplayer.token.ROOM01',
      JSON.stringify({
        state: {
          wireToken: guestWire,
          token: guestToken,
          displayName: 'Guest',
        },
        matchId: 'match-1',
      }),
    );
    mockSession = baseSession('active');
    render(<LobbyPage />);

    await waitFor(() =>
      expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument(),
    );
    expect(
      screen.queryByTestId('networked-gm-rewind-controls'),
    ).not.toBeInTheDocument();
  });

  it('asks the preview adapter for the head from the GM head route', async () => {
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    const previewBtn = await screen.findByTestId(
      'networked-gm-rewind-preview-btn',
    );
    await act(async () => {
      fireEvent.click(previewBtn);
    });

    expect(global.fetch).toHaveBeenCalledWith('/api/matches/match-1/head', {
      method: 'GET',
      headers: { Authorization: `Bearer ${wireToken()}` },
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
  });

  it('reports unavailable without calling the preview adapter when the head read fails', async () => {
    mockFetch(500);
    mockSession = baseSession('active');
    render(<LobbyPage />);
    await unlockVault();

    const previewBtn = await screen.findByTestId(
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

    const previewBtn = await screen.findByTestId(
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
    expect(mockedCommitGmCombatRewind.mock.calls[0]?.[0]).toStrictEqual(
      mockedPreviewGmCombatRewind.mock.calls[0]?.[0],
    );
  });

  it('no longer references the single-player gameplay placeholder copy', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/multiplayer/lobby/[roomCode].tsx'),
      'utf8',
    );
    expect(src).not.toContain('dedicated multiplayer game UI');
    expect(src).toContain('NetworkedGameSurface');
  });
});
