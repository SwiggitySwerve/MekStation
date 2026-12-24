import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    pathname: '/gameplay/games',
    query: {},
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

jest.mock('@/lib/p2p', () => ({
  normalizeRoomCode: (value: string) => value.trim().toUpperCase(),
  useSyncRoomSelector: (
    selector: (state: {
      createRoom: jest.Mock<Promise<string>, []>;
      joinRoom: jest.Mock<Promise<void>, [string]>;
    }) => unknown,
  ) =>
    selector({
      createRoom: jest.fn(async () => 'ROOM01'),
      joinRoom: jest.fn<Promise<void>, [string]>(async () => undefined),
    }),
}));

import GamesListPage from '@/pages/gameplay/games';

const summary: MatchLogSummary = {
  id: 'match-real-1',
  version: 1,
  winner: 'player',
  reason: 'Enemy force destroyed',
  turnCount: 4,
  createdAt: Date.parse('2026-06-21T12:00:00.000Z'),
};

const originalFetch = global.fetch;
const mockFetch = jest.fn();

/** A response carrying only what the page reads. */
function response(ok: boolean, body: unknown) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

describe('GamesListPage real match history', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockFetch.mockReset();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('shows loading, then match-log rows instead of demo data', async () => {
    mockFetch.mockResolvedValue(response(true, { matches: [summary] }));

    render(<GamesListPage />);

    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.getByTestId('new-game-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('games-empty-state')).not.toBeInTheDocument();

    const card = await screen.findByTestId('game-card-match-real-1');
    expect(mockFetch).toHaveBeenCalledWith('/api/matches');
    expect(card).toHaveTextContent(/Match of .*2026/);
    expect(card).not.toHaveTextContent('match-real-1');
    expect(card).toHaveTextContent('Completed');
    expect(screen.getByRole('link', { name: /Match of/ })).toHaveAttribute(
      'href',
      '/gameplay/games/match-real-1',
    );
    expect(card).toHaveTextContent('Turn: 4');
    expect(
      screen.queryByRole('status', { name: 'Loading' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('game-card-demo')).not.toBeInTheDocument();
  });

  it('renders a real empty state when no match logs exist', async () => {
    mockFetch.mockResolvedValue(response(true, { matches: [] }));

    render(<GamesListPage />);

    expect(await screen.findByTestId('games-empty-state')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Guided Battle' })).toHaveAttribute(
      'href',
      '/gameplay/demo',
    );
    expect(screen.queryByTestId('game-card-demo')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Watch Demo Replay' }),
    ).toHaveAttribute('href', '/gameplay/games/demo/replay');
    fireEvent.click(screen.getByTestId('new-game-btn'));
    expect(mockRouterPush).toHaveBeenCalledWith('/gameplay/games/demo');
  });

  it('shows an error, not the empty state, when the request fails', async () => {
    const json = jest.fn(async () => ({ error: 'database unavailable' }));
    mockFetch.mockResolvedValue({ ok: false, status: 500, json });

    render(<GamesListPage />);

    expect(await screen.findByText('Failed to load games')).toBeInTheDocument();
    expect(json).toHaveBeenCalled();
    expect(screen.queryByTestId('games-empty-state')).not.toBeInTheDocument();
    expect(screen.getByTestId('new-game-btn')).toBeInTheDocument();
  });

  it('shows the error when the request never gets an answer', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));

    render(<GamesListPage />);

    expect(await screen.findByText('Failed to load games')).toBeInTheDocument();
  });
});
