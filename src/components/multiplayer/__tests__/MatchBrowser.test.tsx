/**
 * MatchBrowser component tests — M3 (task 3).
 *
 * Covers the Match Browser requirement scenarios: lists joinable
 * lobbies with layout/host/occupancy, one-click join navigates to
 * `/multiplayer/lobby/[roomCode]`, reflects lobby lifecycle changes on
 * refresh, and shows an empty state (not an error) when no lobbies.
 */

import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import type {
  IJoinableLobby,
  ISpectatableMatch,
} from '@/lib/multiplayer/server/joinableLobbies';

import { recallRunningMatch } from '@/lib/multiplayer/client/runningMatches';

import { MatchBrowser } from '../MatchBrowser';

function lobby(overrides: Partial<IJoinableLobby> = {}): IJoinableLobby {
  return {
    matchId: 'm1',
    roomCode: 'ABC123',
    layout: '1v1',
    hostDisplayName: 'Host One',
    occupancy: {
      humanSeats: 2,
      occupiedHumanSeats: 1,
      openHumanSeats: 1,
      aiSeats: 0,
      spectatorSeats: 0,
    },
    fogOfWar: false,
    createdAt: '2026-05-10T00:00:00.000Z',
    ...overrides,
  };
}

/** A running match, as the lobby list returns it. */
function runningMatch(
  overrides: Partial<ISpectatableMatch> = {},
): ISpectatableMatch {
  const { roomCode: _roomCode, ...match } = lobby();
  return {
    ...match,
    own: false,
    sides: [
      { players: ['Host One'], hasAi: false },
      { players: [], hasAi: true },
    ],
    ...overrides,
  };
}

/** A fetch stub that returns the given lists as the JSON body. */
function fetchReturning(
  lobbies: readonly IJoinableLobby[],
  spectatable: readonly ISpectatableMatch[] = [],
): jest.Mock<Promise<Response>> {
  return jest.fn(async () =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: async () => Promise.resolve({ lobbies, spectatable }),
    } as Response),
  );
}

describe('MatchBrowser', () => {
  it('shows the unlock prompt when no token is supplied', () => {
    render(<MatchBrowser wireToken={null} onJoinLobby={jest.fn()} />);
    expect(screen.getByTestId('match-browser')).toBeInTheDocument();
    expect(screen.queryByTestId('match-browser-list')).not.toBeInTheDocument();
  });

  it('lists joinable lobbies with layout, host, and occupancy', async () => {
    // Scenario: Browser lists joinable lobbies.
    const fetchImpl = fetchReturning([
      lobby({ matchId: 'm1', roomCode: 'ROOM01', hostDisplayName: 'Alice' }),
      lobby({ matchId: 'm2', roomCode: 'ROOM02', hostDisplayName: 'Bob' }),
    ]);
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-list')).toBeInTheDocument(),
    );
    const rows = screen.getAllByTestId('match-browser-row');
    expect(rows).toHaveLength(2);
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent(/^Alice1 vs 11Join$/);
    expect(
      screen.getByRole('button', { name: "Join Alice's Lobby" }),
    ).toBeVisible();
  });

  it('one-click join navigates to the lobby room code', async () => {
    // Scenario: One-click join navigates into the lobby.
    const onJoinLobby = jest.fn();
    const fetchImpl = fetchReturning([lobby({ roomCode: 'JOINME' })]);
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={onJoinLobby} refreshMs={0} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-join')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('match-browser-join'));
    expect(onJoinLobby).toHaveBeenCalledWith('JOINME');
  });

  it('shows an empty state — not an error — when no lobbies', async () => {
    // Scenario: Empty browser state.
    const fetchImpl = fetchReturning([]);
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-empty')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('match-browser-error')).not.toBeInTheDocument();
  });

  it('leads a player back into their own running match', async () => {
    global.fetch = fetchReturning(
      [],
      [runningMatch({ matchId: 'match-7', own: true })],
    );
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    expect(
      await screen.findByRole('link', { name: /^Return to Host One vs AI/ }),
    ).toHaveAttribute('href', '/multiplayer/lobby/match-7');
    expect(screen.queryByRole('link', { name: /^Watch/ })).toBeNull();
  });

  it('offers a Watch link to the spectator page for each running match', async () => {
    const fetchImpl = fetchReturning(
      [],
      [
        runningMatch({
          matchId: 'match 7',
          sides: [
            { players: ['Carol'], hasAi: false },
            { players: ['Gil'], hasAi: true },
          ],
        }),
        // The same host and side, so only the time tells this one apart.
        runningMatch({ matchId: 'match 8' }),
        runningMatch({
          matchId: 'match 9',
          createdAt: '2026-05-10T00:30:00.000Z',
        }),
      ],
    );
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    const watch = await screen.findByRole('link', {
      name: /^Watch Carol vs Gil, AI, Created May \d+, 2026/,
    });
    expect(watch).toHaveAttribute('href', '/multiplayer/spectate/match%207');
    const names = screen
      .getAllByRole('link', { name: /^Watch / })
      .map((link) => link.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(3);
    // The page behind the link can name its match before it may ask the server.
    expect(recallRunningMatch('match 7')?.players).toBe('Carol vs Gil, AI');
    expect(recallRunningMatch('another')).toBeNull();
    // The server lists running matches only when asked.
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/multiplayer/lobbies?include=spectatable',
      expect.anything(),
    );
    expect(screen.queryByTestId('match-browser-join')).not.toBeInTheDocument();
  });

  it('shows no running matches section when nothing is being played', async () => {
    global.fetch = fetchReturning([lobby()]);
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    await screen.findByTestId('match-browser-row');
    expect(
      screen.queryByRole('heading', { name: 'Running Matches' }),
    ).not.toBeInTheDocument();
  });

  it('reflects lobby lifecycle changes on explicit refresh', async () => {
    // Scenario: Browser reflects lobby lifecycle changes — a lobby that
    // fills up or launches drops off the list after a refresh.
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () =>
          Promise.resolve({
            lobbies: [lobby({ roomCode: 'GONE01' })],
            spectatable: [],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => Promise.resolve({ lobbies: [], spectatable: [] }),
      });
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-list')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('match-browser-refresh'));
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-empty')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('match-browser-row')).not.toBeInTheDocument();
  });

  it('surfaces a fetch failure as an error state', async () => {
    const fetchImpl = jest.fn(async () =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: async () => Promise.resolve({ error: 'boom' }),
      } as Response),
    );
    global.fetch = fetchImpl;
    render(
      <MatchBrowser wireToken="tok" onJoinLobby={jest.fn()} refreshMs={0} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('match-browser-error')).toBeInTheDocument(),
    );
  });

  it('auto-refreshes on the interval', async () => {
    jest.useFakeTimers();
    try {
      const fetchImpl = fetchReturning([lobby()]);
      global.fetch = fetchImpl;
      render(
        <MatchBrowser
          wireToken="tok"
          onJoinLobby={jest.fn()}
          refreshMs={1000}
        />,
      );
      // initial fetch
      await act(async () => {
        await Promise.resolve();
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      await act(async () => {
        jest.advanceTimersByTime(1000);
        await Promise.resolve();
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
