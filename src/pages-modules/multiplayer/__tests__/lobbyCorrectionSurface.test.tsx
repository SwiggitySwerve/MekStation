/**
 * The host GM's rewind control on the production multiplayer pages: the lobby
 * page wires it to the server, and nobody but the host sees it.
 *
 * Lives here rather than under `src/pages` because `next.config.ts` would
 * pick up a `.tsx` there as a route.
 */

import '@testing-library/jest-dom';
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

const mockQuery: { roomCode?: string; matchId?: string } = {
  roomCode: 'ROOM01',
};
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockQuery }),
}));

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
import SpectatePage from '@/pages/multiplayer/spectate/[matchId]';

const mockedPreview = previewGmCombatRewind as jest.MockedFunction<
  typeof previewGmCombatRewind
>;
const mockedCommit = commitGmCombatRewind as jest.MockedFunction<
  typeof commitGmCombatRewind
>;

// =============================================================================
// Fixtures
// =============================================================================

const HOST_ID = 'pid_3yJ8Qw1aBcDeFgHiJkLmNoPqRsTuVwXyZ';
const GUEST_ID = 'pid_guest';
const TOKEN_KEY = 'mekstation.multiplayer.token.ROOM01';

function wireTokenFor(playerId: string): string {
  return encodeTokenForWire({
    playerId,
    issuedAt: '2026-09-17T00:00:00.000Z',
    expiresAt: '2099-01-01T00:00:00.000Z',
    publicKey: 'cHVibGljLWtleQ==',
    signature: 'c2lnbmF0dXJl',
  });
}

/** Seed the page's per-room identity so the vault prompt is skipped. */
function seedIdentity(playerId: string, displayName: string): void {
  const wire = wireTokenFor(playerId);
  const token = decodeTokenFromWire(wire);
  if (!token) throw new Error('fixture token did not decode');
  window.sessionStorage.setItem(
    TOKEN_KEY,
    JSON.stringify({
      state: { wireToken: wire, token, displayName },
      matchId: 'match-1',
    }),
  );
}

function lobbyState(): ILobbyUpdated {
  return {
    kind: 'LobbyUpdated',
    matchId: 'match-1',
    ts: '2026-09-17T00:00:00.000Z',
    status: 'active',
    hostPlayerId: HOST_ID,
    seats: [
      {
        slotId: 'alpha-1',
        side: 'Alpha',
        seatNumber: 1,
        occupant: { playerId: HOST_ID, displayName: 'Host' },
        kind: 'human',
        ready: true,
      },
      {
        slotId: 'bravo-1',
        side: 'Bravo',
        seatNumber: 1,
        occupant: { playerId: GUEST_ID, displayName: 'Guest' },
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
    { id: 'match-1', createdAt: '2026-09-17T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session);
  return { mirror: buildMirrorSession(session.events), events: session.events };
}

function activeSession(): IUseMultiplayerSessionResult {
  const { mirror, events } = buildMirror();
  return {
    status: 'ready',
    lobbyState: lobbyState(),
    events: [],
    error: null,
    sendIntent: jest.fn(),
    lastSeq: -1,
    mirrorSession: mirror,
    mirrorEvents: events,
    mirrorBlocked: null,
    sendGameIntent: jest.fn(() => true),
    intentError: null,
    ownPicks: null,
    clearIntentError: jest.fn(),
    pausedInfo: null,
    closedInfo: null,
    projectionSignal: null,
  };
}

function mockFetch(): void {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/matches/match-1/head') {
      return {
        status: 200,
        json: async () => ({
          branchId: 'root',
          revision: 4,
          effectiveGeneration: 1,
          digest: '4'.repeat(64),
          rewindPoints: [
            { revision: 3, orderFirstRevision: 3, turn: 1, phase: 'movement' },
          ],
        }),
      } as Response;
    }
    if (url.includes('/api/multiplayer/invites/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ matchId: 'match-1', status: 'active' }),
      } as Response;
    }
    if (url.includes('/spectate')) {
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    }
    if (url.includes('/api/multiplayer/auth/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          token: wireTokenFor(GUEST_ID),
          playerId: GUEST_ID,
          displayName: 'Watcher',
        }),
      } as Response;
    }
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  }) as unknown as typeof fetch;
}

const GM_TESTIDS = [
  'networked-gm-rewind-controls',
  'networked-gm-rewind-preview-btn',
] as const;

// =============================================================================
// Rows
// =============================================================================

describe('multiplayer lobby page - the host GM rewind control', () => {
  beforeEach(() => {
    mockQuery.roomCode = 'ROOM01';
    delete mockQuery.matchId;
    mockFetch();
    window.sessionStorage.clear();
    mockedPreview.mockReset();
    mockedPreview.mockResolvedValue({ kind: 'unavailable' });
    mockedCommit.mockReset();
  });

  it('mounts the rewind control for the host GM', async () => {
    seedIdentity(HOST_ID, 'Host');
    mockSession = activeSession();
    render(<LobbyPage />);

    await waitFor(() =>
      expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument(),
    );
    for (const testId of GM_TESTIDS) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
  });

  it('previews and commits a rewind with the private reason', async () => {
    seedIdentity(HOST_ID, 'Host');
    mockSession = activeSession();
    mockedPreview.mockResolvedValueOnce({
      kind: 'preview',
      matchId: 'match-1',
      targetRevision: 3,
      priorHead: { branchId: 'root', revision: 4, effectiveGeneration: 1 },
      changedViewerIds: [],
      entries: [],
    });
    render(<LobbyPage />);
    fireEvent.click(
      await screen.findByTestId('networked-gm-rewind-preview-btn'),
    );
    const confirm = await screen.findByTestId('gm-rewind-confirm');
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Private Reason (GM Only)'), {
      target: { value: 'wrong hex' },
    });
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockedCommit).toHaveBeenCalledTimes(1);
    expect(mockedCommit).toHaveBeenCalledWith(
      expect.objectContaining({ targetRevision: 3, reason: 'wrong hex' }),
    );
  });

  it('mounts none of it for a player at the same table', async () => {
    seedIdentity(GUEST_ID, 'Guest');
    mockSession = activeSession();
    render(<LobbyPage />);

    await waitFor(() =>
      expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument(),
    );
    for (const testId of GM_TESTIDS) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
  });
});

describe('multiplayer spectate page - the host GM rewind control', () => {
  beforeEach(() => {
    delete mockQuery.roomCode;
    mockQuery.matchId = 'match-1';
    mockFetch();
    window.sessionStorage.clear();
    mockedPreview.mockReset();
    mockedPreview.mockResolvedValue({ kind: 'unavailable' });
    mockedCommit.mockReset();
  });

  it('mounts none of it for a spectator', async () => {
    mockSession = activeSession();
    render(<SpectatePage />);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Watch Match' }),
      ).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'hunter2' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Watch Match' }));
    });

    await waitFor(() =>
      expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument(),
    );
    for (const testId of GM_TESTIDS) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
  });
});
