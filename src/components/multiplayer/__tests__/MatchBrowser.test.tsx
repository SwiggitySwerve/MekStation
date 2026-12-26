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
  within,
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

function openAfterConnection(join: (id: string) => void) {
  return async (id: string, prepare?: () => Promise<unknown>) => {
    if (prepare) await prepare();
    join(id);
  };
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

  it('opens the saved home connection before going to the running battle', async () => {
    const fetchImpl = fetchReturning(
      [],
      [runningMatch({ own: true, resumeHome: true })],
    );
    global.fetch = fetchImpl;
    const join = jest.fn();
    render(
      <MatchBrowser
        wireToken="tok"
        onJoinLobby={openAfterConnection(join)}
        refreshMs={0}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /^Resume Battle/ }),
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/multiplayer/home-door',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
        body: JSON.stringify({ matchId: 'm1', resume: true }),
      }),
    );
    await waitFor(() => expect(join).toHaveBeenCalledWith('m1'));
  });

  /** @spec docs/OPEN-WORK.md R4 */
  it('keeps one local action on the refused save across a refresh, even with the same players', async () => {
    const saved = runningMatch({ own: true, resumeHome: true });
    const other = runningMatch({
      matchId: 'another',
      own: true,
      createdAt: '2026-05-10T01:00:00.000Z',
    });
    const fetchImpl = fetchReturning([], [other, saved]);
    global.fetch = fetchImpl;
    const join = jest.fn();
    render(
      <MatchBrowser
        wireToken="tok"
        onJoinLobby={openAfterConnection(join)}
        refreshMs={0}
      />,
    );
    const resume = await screen.findByRole('button', {
      name: /^Resume Battle Host One vs AI, Created/,
    });
    const [home, previous] = screen.getAllByTestId('match-browser-running-row');
    expect(home).toContainElement(resume);
    expect(home).toHaveTextContent('1 vs 1');
    expect(home).toHaveTextContent(/saved home network/i);
    expect(screen.queryByText(/Create a match and send/)).toBeNull();
    expect(
      within(previous).getByRole('link', { name: /^Return to/ }),
    ).toHaveAttribute('href', '/multiplayer/lobby/another');
    const reason = 'Choose a network in the battle to let friends back in.';
    fetchImpl.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: reason }),
    } as Response);
    fireEvent.click(resume);
    expect(await within(home).findByText(reason)).toBeVisible();
    await act(async () => {
      fireEvent.click(screen.getByTestId('match-browser-refresh'));
    });
    const local = within(home).getByRole('button', {
      name: 'Open on This Computer',
    });
    expect(local).toHaveAccessibleDescription(
      /Host One vs AI.*Created.*Choose a network/,
    );
    expect(within(home).getAllByRole('button')).toEqual([local]);
    expect(home).not.toHaveTextContent(
      /saved home network|reopens your home connection/i,
    );
    expect(previous).not.toHaveTextContent(reason);
    await act(async () => {
      fireEvent.click(local);
    });
    expect(join.mock.calls).toEqual([['m1']]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('offers to return locally when the saved network is gone', async () => {
    const fetchImpl = fetchReturning(
      [],
      [runningMatch({ own: true, resumeHome: true })],
    );
    global.fetch = fetchImpl;
    const join = jest.fn();
    render(
      <MatchBrowser
        wireToken="tok"
        onJoinLobby={openAfterConnection(join)}
        refreshMs={0}
      />,
    );
    const button = await screen.findByRole('button', {
      name: /^Resume Battle/,
    });
    fetchImpl.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Network changed.' }),
    } as Response);
    fireEvent.click(button);
    expect(await screen.findByText('Network changed.')).toBeVisible();
    expect(join).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Resume Battle/ })).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Open on This Computer' }),
      );
    });
    expect(join).toHaveBeenCalledWith('m1');
  });

  it('keeps the server error and retries a temporary failure on the same battle', async () => {
    const fetchImpl = fetchReturning(
      [],
      [runningMatch({ own: true, resumeHome: true })],
    );
    global.fetch = fetchImpl;
    const join = jest.fn();
    render(
      <MatchBrowser
        wireToken="tok"
        onJoinLobby={openAfterConnection(join)}
        refreshMs={0}
      />,
    );
    const resume = await screen.findByRole('button', {
      name: /^Resume Battle/,
    });
    fetchImpl.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Try again later.' }),
    } as Response);
    fireEvent.click(resume);
    expect(await screen.findByText('Try again later.')).toBeVisible();
    expect(join).not.toHaveBeenCalled();
    expect(screen.queryByText('Open on This Computer')).toBeNull();
    await act(async () => {
      fireEvent.click(resume);
    });
    expect(join.mock.calls).toEqual([['m1']]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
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
