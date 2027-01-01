/** Each step of Quick Game opens at the top of the page. */
import { act, render, screen } from '@testing-library/react';

import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { createQuickGameInstance, QuickGameStep } from '@/types/quickgame';

import { QuickGameScreens } from '../QuickGameScreens';

jest.mock('next/router', () => ({
  useRouter: () => ({ isReady: true, query: {}, push: jest.fn() }),
}));
jest.mock('next/head', () => ({ __esModule: true, default: () => null }));
jest.mock('@/hooks/useBattleWorkerEarly', () => ({
  useBattleWorkerEarly: jest.fn(),
}));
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

const goTo = (step: QuickGameStep) =>
  act(async () =>
    useQuickGameStore.setState({
      game: { ...createQuickGameInstance(), step },
    }),
  );
afterEach(() => useQuickGameStore.setState({ game: null }));

it('goes to the top with each step, and nowhere else', async () => {
  await goTo(QuickGameStep.SelectUnits);
  // The app's own <main> is what scrolls.
  const page = () => (
    <main data-testid="page">
      <QuickGameScreens startNow={false} />
    </main>
  );
  const view = render(page());
  const scroller = screen.getByTestId('page');
  for (const step of [
    QuickGameStep.ConfigureScenario,
    QuickGameStep.Review,
    QuickGameStep.Playing,
    QuickGameStep.Results,
  ]) {
    scroller.scrollTop = 400;
    await goTo(step);
    expect(scroller.scrollTop).toBe(0);
  }
  scroller.scrollTop = 400;
  // Another change of the game, such as its map.
  await goTo(QuickGameStep.Results);
  view.rerender(page());
  expect(scroller.scrollTop).toBe(400);
});
