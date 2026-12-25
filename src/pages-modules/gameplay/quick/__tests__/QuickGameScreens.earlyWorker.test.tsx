/** The worker that waits for an automatic battle while the review offers one. */
import { act, render } from '@testing-library/react';

import { openWorker } from '@/lib/encounters/battleWorker';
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

let workers: { terminate: jest.Mock; postMessage: jest.Mock }[];
const waiting = () =>
  workers.filter((worker) => !worker.terminate.mock.calls.length).length;

const goTo = (step: QuickGameStep, played?: 'interactive') =>
  act(async () =>
    useQuickGameStore.setState({
      game: {
        ...createQuickGameInstance(),
        step,
        ...(played && { activeTacticalSession: { id: 'live', mode: played } }),
      },
    }),
  );

beforeEach(() => {
  workers = [];
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: class {
      terminate = jest.fn();
      postMessage = jest.fn();
      constructor() {
        workers.push(this);
      }
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'Worker');
  useQuickGameStore.setState({ game: null });
});

it('keeps the worker of the review until the automatic battle takes it', async () => {
  await goTo(QuickGameStep.ConfigureScenario);
  const page = render(<QuickGameScreens startNow={false} />);
  expect(workers).toHaveLength(0);

  await goTo(QuickGameStep.Review);
  expect(waiting()).toBe(1);

  // The step changes before the battle is ready for the worker.
  await goTo(QuickGameStep.Playing);
  expect(waiting()).toBe(1);
  const battle = openWorker();
  battle.send(0);
  expect(workers).toHaveLength(1);
  expect(workers[0]!.postMessage).toHaveBeenCalledWith(0);

  // A battle being played is closed by its own owner.
  await goTo(QuickGameStep.Results);
  expect(waiting()).toBe(1);
  battle.close();
  expect(waiting()).toBe(0);
  page.unmount();
});

it.each([
  ['the battle is played by hand', 'interactive'],
  ['the player goes back', 'back'],
  ['the page is left', 'leave'],
])('closes the unused worker when %s', async (_, way) => {
  await goTo(QuickGameStep.Review);
  const page = render(<QuickGameScreens startNow={false} />);
  expect(waiting()).toBe(1);

  if (way === 'interactive') await goTo(QuickGameStep.Playing, 'interactive');
  else if (way === 'back') await goTo(QuickGameStep.ConfigureScenario);
  else page.unmount();
  expect(waiting()).toBe(0);
  expect(workers).toHaveLength(1);
});
