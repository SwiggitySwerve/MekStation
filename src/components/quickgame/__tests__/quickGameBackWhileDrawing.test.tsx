/** Back while an enemy force is drawn: the late answer changes nothing. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { atlasQuickGameUnit } from '@/stores/__tests__/quickGameUnit.test-helpers';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { QuickGameStep } from '@/types/quickgame';

import { QuickGameReview } from '../QuickGameReview';
import { ScenarioConfigStep } from '../QuickGameSetupScenarioConfig';

const mockAnswers: ((error?: Error) => void)[] = [];
jest.mock('@/constants/scenario/rats', () => ({
  ...jest.requireActual('@/constants/scenario/rats'),
  loadEnemyForces: () =>
    new Promise<void>((resolve, reject) => {
      mockAnswers.push((error) => (error ? reject(error) : resolve()));
    }),
}));

const store = () => useQuickGameStore.getState();
const step = () => store().game?.step;

function Screens() {
  const at = useQuickGameStore((state) => state.game?.step);
  if (at === QuickGameStep.Review) return <QuickGameReview />;
  if (at === QuickGameStep.ConfigureScenario) return <ScenarioConfigStep />;
  return <p>Select Units</p>;
}

/** Lets a draw ask for the unit lists; the test then answers it. */
const asked = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 1)));
const answer = (index: number, error?: Error) =>
  act(async () => mockAnswers[index]!(error));
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeAll(loadFactionForces);
beforeEach(() => {
  mockAnswers.length = 0;
  store().startNewGame();
  store().addUnit(atlasQuickGameUnit());
  store().nextStep();
  render(<Screens />);
});

async function review() {
  click('Generate Scenario');
  await asked();
  await answer(0);
  expect(step()).toBe(QuickGameStep.Review);
}

it('stays on the configuration when another opponent arrives late', async () => {
  await review();
  const { opponentForce } = store().game!;
  click('Another Opponent');
  await asked();
  click('Back to Configuration');
  // The screen is free at once, not when the old answer comes.
  expect(screen.getByTestId('generate-scenario-btn')).toBeEnabled();

  await answer(1);
  expect(step()).toBe(QuickGameStep.ConfigureScenario);
  expect(store().game!.opponentForce).toBe(opponentForce);
});

it('stays on the unit list when the first scenario arrives late', async () => {
  click('Generate Scenario');
  await asked();
  click('Back');
  await answer(0);
  expect(step()).toBe(QuickGameStep.SelectUnits);
  expect(store()).toMatchObject({ isLoading: false, error: null });
  expect(store().game!.scenario).toBeNull();
});

it('reports nothing when a draw fails after Back', async () => {
  await review();
  click('Another Opponent');
  await asked();
  click('Back to Configuration');
  await answer(1, new Error('offline'));
  expect(store()).toMatchObject({ isLoading: false, error: null });
});

it('waits for the new draw, not the one left behind', async () => {
  await review();
  click('Another Opponent');
  await asked();
  click('Back to Configuration');
  act(() => store().setScenarioConfig({ aiTier: 'Elite' }));
  click('Generate Scenario');
  await asked();

  await answer(1);
  expect(step()).toBe(QuickGameStep.ConfigureScenario);
  expect(store().isLoading).toBe(true);

  await answer(2);
  expect(step()).toBe(QuickGameStep.Review);
  expect(store().isLoading).toBe(false);
  expect(store().game!.opponentForce!.units[0]!.gunnery).toBe(2);
});
