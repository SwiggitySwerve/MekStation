/** Back while an enemy force is drawn: the late answer changes nothing. */
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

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
  click('Draw Opponent');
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
  click('Draw Opponent');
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
  click('Draw Opponent');
  await asked();

  await answer(1);
  expect(step()).toBe(QuickGameStep.ConfigureScenario);
  expect(store().isLoading).toBe(true);

  await answer(2);
  expect(step()).toBe(QuickGameStep.Review);
  expect(store().isLoading).toBe(false);
  expect(store().game!.opponentForce!.units[0]!.gunnery).toBe(2);
});

it('says while the first opponent is drawn that Back stops it', async () => {
  const generate = () => screen.getByTestId('generate-scenario-btn');
  expect(generate()).not.toHaveAccessibleDescription();
  click('Draw Opponent');
  await asked();
  expect(generate()).toBeDisabled();
  expect(generate()).toHaveTextContent('Drawing…');
  expect(generate()).toHaveAccessibleDescription(
    'Drawing an opponent. Back stops it.',
  );

  await answer(0, new Error('offline'));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'No opponent drawnoffline',
  );
  expect(generate()).toBeEnabled();
  // Enabled text must not fade from the disabled colour during the retry.
  expect(generate()).toHaveClass('!transition-none');
  expect(generate()).not.toHaveAccessibleDescription();
  click('Dismiss error');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('locks the starts while another opponent is drawn, and says why it failed beside it', async () => {
  await review();
  const another = () =>
    screen.getByRole('button', { name: 'Another Opponent' });
  const kept = 'Keeps your force, the map and the scenario.';
  expect(another()).toHaveAccessibleDescription(kept);
  click('Another Opponent');
  await asked();
  const drawing = 'Drawing a new opponent. This one stays until it is ready.';
  expect(screen.getByText(drawing)).toHaveAttribute('role', 'status');
  for (const button of [another(), screen.getByTestId('start-game-btn')]) {
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(drawing);
  }
  const opposition = screen.getByRole('region', { name: 'Opposition' });
  expect(opposition).toHaveAttribute('aria-busy', 'true');
  expect(
    screen.getByRole('region', { name: 'Your Force' }),
  ).not.toHaveAttribute('aria-busy');
  // None of the starts was pressed, so none claims to be starting.
  expect(screen.queryByText('Starting…')).toBeNull();

  await answer(1, new Error('offline'));
  expect(
    within(screen.getByRole('region', { name: 'Force Balance' })).getByRole(
      'alert',
    ),
  ).toHaveTextContent(
    'No new opponent drawn. You can still fight this one.offline',
  );
  expect(opposition).not.toHaveAttribute('aria-busy');
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(another()).toHaveAccessibleDescription(kept);
  expect(screen.getByTestId('start-game-btn')).toBeEnabled();
});

it('stops drawing another opponent on the spot and keeps the current one', async () => {
  await review();
  const { opponentForce } = store().game!;
  const stop = () => screen.queryByRole('button', { name: 'Stop Drawing' });
  expect(stop()).toBeNull();
  click('Another Opponent');
  await asked();
  click('Stop Drawing');
  expect(step()).toBe(QuickGameStep.Review);
  expect(stop()).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Another Opponent' }),
  ).toHaveFocus();
  expect(screen.getByTestId('interactive-skirmish-btn')).toBeEnabled();

  await answer(1);
  expect(store().game!.opponentForce).toBe(opponentForce);
  expect(store()).toMatchObject({ isLoading: false, error: null });
});

it('does not take the focus when a draw ends by itself', async () => {
  await review();
  click('Another Opponent');
  await asked();
  const back = screen.getByRole('button', { name: 'Back to Configuration' });
  back.focus();
  await answer(1);
  expect(back).toHaveFocus();
});

it('still says an opponent is drawn to a player who left and came back', async () => {
  await review();
  click('Another Opponent');
  await asked();
  cleanup();
  render(<Screens />);
  expect(
    screen.getByRole('button', { name: 'Another Opponent' }),
  ).toHaveAccessibleDescription(
    'Drawing a new opponent. This one stays until it is ready.',
  );
  await answer(1);
  expect(screen.getByTestId('start-game-btn')).toBeEnabled();
});
