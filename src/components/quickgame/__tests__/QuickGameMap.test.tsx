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
import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
  type IQuickGameScenarioConfig,
} from '@/types/quickgame';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

import { deriveQuickGameResults } from '../quickGameResults.derived';
import { ResultsTabPanels } from '../QuickGameResultsPanels';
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

it('draws the stored map of a hidden convoy, with the starts of hidden rows', async () => {
  setUp(QuickGameStep.Review, {
    scenarioType: 'ConvoyRaid',
    hiddenInformation: 'exact',
    battlefield: {},
  });
  render(<QuickGameReview />);
  await screen.findByRole('img', { name: 'Map preview' }, { timeout: 10_000 });
  const { board } = map()!;

  const drawn = new Map(
    screen
      .getAllByTestId(/^hex--?\d+--?\d+$/)
      .map((hex) => [hex.dataset.testid, hex.dataset.terrain]),
  );
  const expected = createEncounterGrid({
    radius: board.radius,
    terrain: TerrainPreset.Clear,
    board,
  });
  expect(drawn.size).toBe(expected.hexes.size);
  for (const hex of Array.from(expected.hexes.values())) {
    expect(drawn.get(`hex-${hex.coord.q}-${hex.coord.r}`)).toBe(
      getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
        TerrainType.Clear,
    );
  }

  // Each start mark names its hex; its row is the one hidden rules use.
  const row = soloHiddenOpening('exact', board.radius)!.deployRow!;
  for (const [side, r] of [
    ['player', row],
    ['opponent', -row],
  ] as const) {
    const marked = screen
      .getAllByTestId(/^hex--?\d+--?\d+$/)
      .filter((hex) =>
        hex
          .querySelector('title')!
          .textContent!.endsWith(
            side === 'player' ? 'Player Start Row' : 'Opponent Start Row',
          ),
      )
      .map((hex) =>
        Number(hex.dataset.testid!.match(/^hex--?\d+-(-?\d+)$/)![1]),
      );
    expect(marked.length).toBeGreaterThan(0);
    expect(new Set(marked)).toEqual(new Set([r]));
  }
});

it('keeps every way to start, and why it is off, in the bar in view', async () => {
  setUp(QuickGameStep.Review, { battlefield: {} });
  render(<QuickGameReview />);
  const bar = screen.getByTestId('quick-game-start-bar');
  expect(bar).toHaveAttribute('data-action-bar');
  for (const button of play()) expect(bar).toContainElement(button);
  expect(bar).toHaveTextContent('Waiting for the map.');
  await screen.findByRole('img', { name: 'Map preview' }, { timeout: 10_000 });
  expect(bar).not.toHaveTextContent('Waiting for the map.');
});

it('takes the old map off when a new one cannot be made', async () => {
  setUp(QuickGameStep.Review, { battlefield: {} });
  render(<QuickGameReview />);
  await screen.findByRole('img', { name: 'Map preview' }, { timeout: 10_000 });
  for (const button of play()) expect(button).toBeEnabled();

  jest.mocked(quickGameBattlefield).mockReturnValueOnce(undefined);
  fireEvent.click(screen.getByRole('button', { name: 'New Map' }));
  await screen.findByText(
    'The map could not be made. Choose New Map to try another.',
  );
  expect(map()).toBeUndefined();
  expect(screen.queryByRole('img', { name: 'Map preview' })).toBeNull();
  for (const button of play()) expect(button).toBeDisabled();
});

it('names the generated map on the results, not the preset', () => {
  setUp(QuickGameStep.Review, { battlefield: { landform: 'hills' } });
  const { scenario, scenarioConfig } = useQuickGameStore.getState().game!;
  const battlefield = quickGameBattlefield(
    scenarioConfig,
    scenario!.mapPreset.radius,
    4711,
  )!;
  render(
    <ResultsTabPanels
      activeTab="summary"
      onCloseReplay={() => {}}
      gameId="game"
      scenario={{ ...scenario!, battlefield }}
      events={[]}
      viewModel={deriveQuickGameResults(
        null,
        useQuickGameStore.getState().game,
      )}
      keyMoments={[]}
    />,
  );
  expect(
    screen.getByText(`${battlefield.board.name} - Temperate Hills`),
  ).toBeVisible();
  expect(
    screen.queryByText(scenario!.mapPreset.name, { exact: false }),
  ).toBeNull();
});
