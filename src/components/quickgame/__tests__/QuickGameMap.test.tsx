/** `Generated Map` in Quick Game: chosen in setup, drawn and redrawn on Review. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { loadEnemyForces } from '@/constants/scenario/rats';
import { quickGameBattlefield } from '@/lib/quick-game/quickGameBattlefield';
import { quickGameScenarioRequest } from '@/lib/quick-game/quickGameOpponent';
import { scenarioGenerator } from '@/services/generators';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
  type IQuickGameScenarioConfig,
} from '@/types/quickgame';

import { QuickGameReview } from '../QuickGameReview';
import { ScenarioConfigStep } from '../QuickGameSetupScenarioConfig';

// Passes through to the real generator unless a test says no map can be made.
jest.mock('@/lib/quick-game/quickGameBattlefield', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/quick-game/quickGameBattlefield')
  >('@/lib/quick-game/quickGameBattlefield');
  return {
    ...actual,
    quickGameBattlefield: jest.fn(actual.quickGameBattlefield),
  };
});

const config = () => useQuickGameStore.getState().game!.scenarioConfig;
const map = () => useQuickGameStore.getState().game!.scenario!.battlefield;
const play = () =>
  [/auto-resolve/i, /watch ai battle/i, /interactive skirmish/i].map((name) =>
    screen.getByRole('button', { name }),
  );

function setUp(
  step: QuickGameStep,
  overrides: Partial<IQuickGameScenarioConfig> = {},
): void {
  const game = createQuickGameInstance();
  game.step = step;
  game.scenarioConfig = {
    ...game.scenarioConfig,
    enemyFaction: 'PIR',
    modifierCount: 0,
    ...overrides,
  };
  const force = {
    name: 'Player Force',
    units: [
      createQuickGameUnit({
        sourceUnitId: 'atlas-as7-d',
        name: 'Atlas AS7-D',
        chassis: 'Atlas',
        variant: 'AS7-D',
        bv: 1897,
        tonnage: 100,
        maxArmor: {},
        maxStructure: {},
      }),
    ],
    totalBV: 1897,
    totalTonnage: 100,
  };
  game.playerForce = force;
  if (step === QuickGameStep.Review) {
    game.opponentForce = force;
    game.scenario = scenarioGenerator.generate(
      quickGameScenarioRequest(game, 11),
    );
  }
  useQuickGameStore.setState({ game, error: null, isLoading: false });
}

beforeAll(loadEnemyForces);
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

it('offers a generated map among the biomes, with a landform', async () => {
  setUp(QuickGameStep.ConfigureScenario, { biome: 'forest' });
  render(<ScenarioConfigStep />);
  expect(screen.queryByLabelText('Landform')).not.toBeInTheDocument();
  const biome = screen.getByLabelText('Biome (optional)');
  expect(biome).toHaveValue('forest');

  fireEvent.change(biome, { target: { value: 'generated_map' } });
  expect(config().battlefield).toEqual({});
  expect(config().biome).toBeUndefined();
  expect(biome).toHaveValue('generated_map');

  const landform = screen.getByLabelText('Landform');
  expect(landform).toHaveValue('');
  await screen.findByRole('option', { name: 'Hills' });
  expect(landform.querySelector('option')).toHaveTextContent('Any');
  fireEvent.change(landform, { target: { value: 'hills' } });
  expect(config().battlefield).toEqual({ landform: 'hills' });

  fireEvent.change(biome, { target: { value: 'desert' } });
  expect(config().biome).toBe('desert');
  expect(config().battlefield).toBeUndefined();
});

it('draws the map on Review and keeps Start off until it stands', async () => {
  setUp(QuickGameStep.Review, { battlefield: { landform: 'hills' } });
  render(<QuickGameReview />);
  expect(screen.getByText('Drawing...')).toBeVisible();
  for (const button of play()) expect(button).toBeDisabled();

  await screen.findByRole('img', { name: 'Map preview' }, { timeout: 10_000 });
  for (const button of play()) expect(button).toBeEnabled();
  const { name } = map()!.board;
  expect(screen.getByText(name)).toBeVisible();
  expect(screen.getByText('Temperate Hills')).toBeVisible();
  expect(screen.queryByText(/open plains|rolling hills/i)).toBeNull();

  const before = useQuickGameStore.getState().game!;
  fireEvent.click(screen.getByRole('button', { name: 'New Map' }));
  for (const button of play()) expect(button).toBeDisabled();
  await waitFor(() => expect(map()!.board.name).not.toBe(name), {
    timeout: 10_000,
  });
  const after = useQuickGameStore.getState().game!;
  expect(after.opponentForce).toBe(before.opponentForce);
  expect(after.scenario!.modifiers).toBe(before.scenario!.modifiers);
  expect(after.scenario!.mapPreset).toBe(before.scenario!.mapPreset);
});

it('says when a map could not be made, and keeps Start off', async () => {
  const made = jest.mocked(quickGameBattlefield);
  made.mockClear();
  made.mockReturnValueOnce(undefined);
  setUp(QuickGameStep.Review, { battlefield: {} });
  render(<QuickGameReview />);

  expect(
    await screen.findByText(
      'The map could not be made. Choose New Map to try another.',
    ),
  ).toBeVisible();
  for (const button of play()) expect(button).toBeDisabled();
  expect(map()).toBeUndefined();
  expect(made).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'New Map' }));
  await waitFor(() => expect(map()).toBeDefined(), { timeout: 10_000 });
  for (const button of play()) expect(button).toBeEnabled();
});

it('shows a preset scenario as before, with no map card', () => {
  setUp(QuickGameStep.Review);
  render(<QuickGameReview />);
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  for (const button of play()) expect(button).toBeEnabled();
});
