/** An error stands in one place: the page's, or beside the step's own buttons. */
import { act, render, screen } from '@testing-library/react';

import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { createQuickGameInstance, QuickGameStep } from '@/types/quickgame';

import { QuickGameScreens } from '../QuickGameScreens';

jest.mock('next/router', () => ({
  useRouter: () => ({ isReady: true, query: {}, push: jest.fn() }),
}));
jest.mock('next/head', () => ({ __esModule: true, default: () => null }));
jest.mock('../quickGameLoaders', () => ({
  loadPlay: async () => ({ QuickGamePlay: () => null }),
  loadResults: async () => ({ QuickGameResults: () => null }),
  preloadQuickGame: async () => undefined,
}));
jest.mock('@/components/quickgame/QuickGameReview', () => ({
  QuickGameReview: () => null,
}));
jest.mock('@/components/quickgame/QuickGameSetup', () => ({
  QuickGameSetup: () => null,
}));

afterEach(() =>
  act(() => useQuickGameStore.setState({ game: null, error: null })),
);

it.each([
  [QuickGameStep.SelectUnits, 1],
  [QuickGameStep.ConfigureScenario, 0],
  [QuickGameStep.Review, 0],
  [QuickGameStep.Results, 1],
])('on %s the page itself shows it %i times', async (step, times) => {
  useQuickGameStore.setState({
    game: { ...createQuickGameInstance(), step },
    error: 'offline',
  });
  await act(async () => {
    render(<QuickGameScreens startNow={false} />);
  });
  const shown = screen.queryAllByRole('alert');
  expect(shown.map((alert) => alert.textContent)).toEqual(
    Array<string>(times).fill('offline'),
  );
});
