/**
 * What Quick Game loads before its start screen, and what happens when a
 * later screen arrives late, not at all, or in the middle of a game.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  createQuickGameInstance,
  QuickGameStep,
  QUICK_GAME_STORAGE_KEY,
} from '@/types/quickgame';

const mockLoaded: string[] = [];
let mockOffline: string[] = [];

/** Records the first load of a module, or fails it as a cut connection does. */
function mockLoad(name: string): void {
  if (mockOffline.includes(name)) throw new Error(`Failed to load ${name}`);
  mockLoaded.push(name);
}

jest.mock('@/stores/useQuickGameStore', () => {
  mockLoad('store');
  return jest.requireActual('@/stores/useQuickGameStore');
});
jest.mock('@/components/quickgame/QuickGameSetup', () => {
  mockLoad('setup');
  return { QuickGameSetup: () => <h2>Setup screen</h2> };
});
jest.mock('@/components/quickgame/QuickGameReview', () => {
  mockLoad('review');
  return { QuickGameReview: () => <h2>Review screen</h2> };
});
jest.mock('@/components/quickgame/QuickGameResults', () => {
  mockLoad('results');
  return { QuickGameResults: () => <h2>Results screen</h2> };
});
jest.mock('@/pages-modules/gameplay/quick/QuickGamePlay', () => {
  mockLoad('play');
  return { QuickGamePlay: () => <h2>Battle screen</h2> };
});
jest.mock('@/stores/useQuickGameStore.battle', () => {
  mockLoad('battle');
  return {};
});
jest.mock('next/head', () => ({ __esModule: true, default: () => null }));
jest.mock('next/router', () => ({
  useRouter: () => ({ isReady: true, query: {}, push: jest.fn() }),
}));

function loadPage(): React.ComponentType {
  return (
    jest.requireActual('@/pages/gameplay/quick') as {
      default: React.ComponentType;
    }
  ).default;
}

/** Leaves the game of an earlier page load in this tab, as the store writes it. */
function storeGame(step: QuickGameStep): string {
  const game = { ...createQuickGameInstance(), step };
  sessionStorage.setItem(
    QUICK_GAME_STORAGE_KEY,
    JSON.stringify({ state: { game }, version: 0 }),
  );
  return game.id;
}

function storedGameId(): string | undefined {
  const raw = sessionStorage.getItem(QUICK_GAME_STORAGE_KEY);
  return raw
    ? (JSON.parse(raw) as { state: { game: { id: string } | null } }).state.game
        ?.id
    : undefined;
}

/** Lets every quiet load that has begun finish. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe('Quick Game first load', () => {
  beforeEach(() => {
    // Fresh app modules for every test, on the React that renders them.
    jest.resetModules();
    jest.doMock('react', () => React);
    mockLoaded.length = 0;
    mockOffline = [];
    sessionStorage.clear();
  });

  it('loads none of the later screens or the game store with the page', () => {
    loadPage();
    expect(mockLoaded).toEqual([]);
  });

  it('loads the setup without the battle, its engine or its results', () => {
    jest.requireActual('@/pages-modules/gameplay/quick/QuickGameScreens');
    expect([...mockLoaded].sort()).toEqual(['review', 'setup', 'store']);
  });

  it('fetches every later screen behind the start screen', async () => {
    const Page = loadPage();
    render(<Page />);
    expect(screen.getByTestId('start-quick-game-btn')).toBeEnabled();
    await settle();
    expect([...mockLoaded].sort()).toEqual([
      'battle',
      'play',
      'results',
      'review',
      'setup',
      'store',
    ]);
    expect(screen.getByTestId('start-quick-game-btn')).toBeEnabled();
    expect(storedGameId()).toBeUndefined();
  });

  it('fetches the engine, then the results, and the large battle screen last', async () => {
    const Page = loadPage();
    render(<Page />);
    await settle();
    expect(mockLoaded.slice(-3)).toEqual(['battle', 'results', 'play']);
  });

  it('leaves the later stages alone once the player has gone, until they are back', async () => {
    const Page = loadPage();
    const visit = render(<Page />);
    visit.unmount();
    await settle();
    expect([...mockLoaded].sort()).toEqual(['review', 'setup', 'store']);
    render(<Page />);
    await settle();
    expect(mockLoaded.slice(-3)).toEqual(['battle', 'results', 'play']);
  });

  it('needs one Try Again for a battle that lost its screen and its engine', async () => {
    storeGame(QuickGameStep.Playing);
    mockOffline = ['play'];
    const Page = loadPage();
    render(<Page />);
    await screen.findByRole('alert');
    const { useQuickGameStore } = jest.requireMock(
      '@/stores/useQuickGameStore',
    ) as typeof import('@/stores/useQuickGameStore');
    const startBattle = jest.fn(async () => {});
    act(() => useQuickGameStore.setState({ error: 'No engine', startBattle }));
    mockOffline = [];
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText('Battle screen')).toBeInTheDocument();
    expect(startBattle).toHaveBeenCalledTimes(1);
  });

  it('starts one game when the button is pressed before its screen arrived', async () => {
    const Page = loadPage();
    render(<Page />);
    fireEvent.click(screen.getByTestId('start-quick-game-btn'));
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(await screen.findByText('Setup screen')).toBeInTheDocument();
    const started = storedGameId();
    expect(started).toBeDefined();
    await settle();
    expect(storedGameId()).toBe(started);
  });

  it('says so and tries again when the setup could not be loaded', async () => {
    mockOffline = ['store'];
    const Page = loadPage();
    render(<Page />);
    await settle();
    fireEvent.click(screen.getByTestId('start-quick-game-btn'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not be loaded/,
    );
    mockOffline = [];
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText('Setup screen')).toBeInTheDocument();
  });

  it.each([
    [QuickGameStep.Results, 'results', 'Results screen'],
    [QuickGameStep.Playing, 'play', 'Battle screen'],
  ])(
    'keeps the game when its %s screen could not be loaded',
    async (step, module, heading) => {
      const id = storeGame(step);
      mockOffline = [module];
      const Page = loadPage();
      render(<Page />);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /could not be loaded/,
      );
      expect(storedGameId()).toBe(id);
      mockOffline = [];
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      expect(await screen.findByText(heading)).toBeInTheDocument();
      expect(storedGameId()).toBe(id);
    },
  );

  it.each([
    [QuickGameStep.SelectUnits, 'Setup screen'],
    [QuickGameStep.Review, 'Review screen'],
    [QuickGameStep.Results, 'Results screen'],
  ])('goes on with a stored game at %s', async (step, heading) => {
    const id = storeGame(step);
    const Page = loadPage();
    render(<Page />);
    expect(screen.queryByTestId('start-quick-game-btn')).toBeNull();
    expect(await screen.findByText(heading)).toBeInTheDocument();
    expect(storedGameId()).toBe(id);
  });

  it('shows the start screen after a game was cleared', async () => {
    sessionStorage.setItem(
      QUICK_GAME_STORAGE_KEY,
      JSON.stringify({ state: { game: null }, version: 0 }),
    );
    const Page = loadPage();
    render(<Page />);
    expect(screen.getByTestId('start-quick-game-btn')).toBeEnabled();
    await settle();
    expect(screen.getByTestId('start-quick-game-btn')).toBeEnabled();
  });
});
