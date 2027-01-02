/**
 * Quick Game on a generated map: the picture, the forecast and the battle open
 * on the same hexes.
 */
import '@/lib/p2p/localBattleHost';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IHexGrid } from '@/types/gameplay';
import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { loadEnemyForces } from '@/constants/scenario/rats';
import { createGridFromGeneratedMap } from '@/engine/GameEngine.helpers';
import {
  quickGameBattlefield,
  quickGameLandforms,
  quickGameMapRadius,
} from '@/lib/quick-game/quickGameBattlefield';
import { withConvoyRoad } from '@/lib/quick-game/quickGameConvoyRoad';
import { quickGameScenarioRequest } from '@/lib/quick-game/quickGameOpponent';
import {
  quickGameConvoySide,
  quickGameLandformName,
  quickGameMapWords,
} from '@/lib/quick-game/quickGameScenarios';
import { scenarioGenerator } from '@/services/generators';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import {
  canStartGame,
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
  type IQuickGameInstance,
} from '@/types/quickgame';
import { BiomeType } from '@/types/scenario';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import { hasConvoyRoad } from '@/utils/gameplay/battlefield/convoyWay';
import { rowOfSide, startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { findPath } from '@/utils/gameplay/movement/pathfinding';
import {
  createEncounterGrid,
  createRecoveredGridFromSession,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { useQuickGameStore } from '../useQuickGameStore';
import {
  automaticQuickGame,
  createEngineForQuickGame,
  prepareQuickGameBattle,
} from '../useQuickGameStore.battle';

jest.mock('@/engine/InteractiveSession.persistence', () => ({
  __esModule: true,
  ...jest.requireActual<
    typeof import('@/engine/InteractiveSession.persistence')
  >('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
}));

const SEED = 54321;
const NUMBER = 918273645;

const atlas = () =>
  createQuickGameUnit({
    sourceUnitId: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    variant: 'AS7-D',
    bv: 1897,
    tonnage: 100,
    maxArmor: {},
    maxStructure: {},
  });

function setUp(
  overrides: Partial<IQuickGameScenarioConfig> = {},
  drawMap = true,
): IQuickGameInstance {
  const game = createQuickGameInstance();
  game.step = QuickGameStep.Review;
  game.scenarioConfig = {
    ...game.scenarioConfig,
    modifierCount: 0,
    enemyFaction: 'PIR',
    battlefield: {},
    ...overrides,
  };
  const force = (name: string) => ({
    name,
    units: [atlas(), atlas()],
    totalBV: 3794,
    totalTonnage: 200,
  });
  game.playerForce = force('Player');
  game.opponentForce = force('Opponent');
  const scenario = scenarioGenerator.generate(
    quickGameScenarioRequest(game, SEED),
  );
  const made =
    drawMap && game.scenarioConfig.battlefield
      ? quickGameBattlefield(
          game.scenarioConfig,
          scenario.mapPreset.radius,
          NUMBER,
        )
      : undefined;
  game.scenario = made ? { ...scenario, battlefield: made } : scenario;
  useQuickGameStore.setState({ game, error: null, isLoading: false });
  useQuickGameStore.getState().setSeedOverride(SEED);
  return game;
}

/** Every hex's ground and level, in one order. */
const hexes = (grid: IHexGrid | undefined) =>
  hexTerrainFromGrid(grid!)
    .map(
      ({ coordinate: { q, r }, elevation, features }) =>
        `${q},${r} ${elevation} ${features.map((f) => `${f.type}${f.level}`).join()}`,
    )
    .sort();

/**
 * The map Review shows, built as `DeploymentZonePreview` builds it. It gets no
 * mission: a Quick Game's convoy starts on the usual rows, not an encounter's.
 */
function pictured({ scenario, scenarioConfig }: IQuickGameInstance): IHexGrid {
  const { board } = scenario!.battlefield!;
  return createEncounterGrid({
    radius: board.radius,
    terrain: TerrainPreset.Clear,
    board,
    deployRow: soloHiddenOpening(scenarioConfig.hiddenInformation, board.radius)
      ?.deployRow,
  });
}

beforeAll(loadEnemyForces);
beforeEach(() => {
  resetCanonicalUnitService();
  useQuickGameStore.getState().clearGame();
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    const file = path.join(
      process.cwd(),
      'public',
      decodeURIComponent(url.pathname),
    );
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: true, status: 200, json: async () => data } as Response;
  });
});
afterEach(() => jest.restoreAllMocks());

describe.each([
  ['open', 'Annihilation', undefined],
  ['hidden', 'Annihilation', 'identified'],
  ['escort', 'ConvoyEscort', undefined],
  ['hidden escort', 'ConvoyEscort', 'exact'],
  ['raid', 'ConvoyRaid', undefined],
  ['hidden raid', 'ConvoyRaid', 'exact'],
] as const)('%s', (_name, scenarioType, hiddenInformation) => {
  it('opens picture, forecast and battle on the same hexes', async () => {
    const game = setUp({
      scenarioType,
      ...(hiddenInformation && { hiddenInformation }),
    });
    const { board } = game.scenario!.battlefield!;
    const setup = await prepareQuickGameBattle(game);
    const forecast = automaticQuickGame(setup, SEED).engineConfig;
    const battle = automaticQuickGame(setup, SEED, true).engineConfig;
    const shown = hexes(pictured(game));

    expect(forecast.mapRadius).toBe(board.radius);
    expect(battle.mapRadius).toBe(board.radius);
    expect(hexes(forecast.grid)).toEqual(shown);
    expect(hexes(battle.grid)).toEqual(shown);
    const side = quickGameConvoySide(game.scenarioConfig);
    if (side) {
      const rows = startRowsOf(sizeOf(board), battle.hidden?.deployRow);
      expect(
        hasConvoyRoad(
          hexTerrainFromGrid(battle.grid!),
          sizeOf(board),
          rowOfSide(rows, side),
        ),
      ).toBe(true);
    }
  });
});

it('hands the battle screen the hexes of the picture', async () => {
  const game = setUp({ scenarioType: 'ConvoyRaid' });
  const set = jest
    .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
    .mockImplementation(() => {});
  await useQuickGameStore.getState().startInteractiveSkirmish();
  const session = set.mock.calls[0]![0].getSession();
  expect(hexes(createRecoveredGridFromSession(session))).toEqual(
    hexes(pictured(game)),
  );
});

it('starts nobody in the water of a generated map', async () => {
  const game = setUp();
  game.scenario = { ...game.scenario!, battlefield: wetValley() };
  const setup = await prepareQuickGameBattle(game);
  const opening = (of: typeof setup, fights: boolean) => {
    const { engine, gameUnits } = createEngineForQuickGame(of, SEED, fights);
    return engine
      .createInteractiveSession(of.playerAdapted, of.opponentAdapted, gameUnits)
      .getSession().events;
  };
  expect(wetStarts(opening(setup, false))).toEqual([]);
  expect(wetStarts(opening(setup, true))).toEqual([]);

  // The same hexes without their origin keep the usual starts, in the water.
  const { board, origin } = wetValley();
  const loaded = {
    ...setup,
    game: {
      ...setup.game,
      scenario: {
        ...setup.game.scenario!,
        battlefield: { board, origin: { ...origin, hexesHash: 'another' } },
      },
    },
  };
  expect(wetStarts(opening(loaded, true))).toHaveLength(2);
});

it.each([
  ['escort', 'ConvoyEscort', undefined],
  ['hidden escort', 'ConvoyEscort', 'exact'],
  ['raid', 'ConvoyRaid', undefined],
  ['hidden raid', 'ConvoyRaid', 'exact'],
] as const)(
  'starts every truck of a %s on the road, with a way off the map',
  async (_name, scenarioType, hiddenInformation) => {
    const game = setUp({
      scenarioType,
      ...(hiddenInformation && { hiddenInformation }),
    });
    const setup = await prepareQuickGameBattle(game);
    for (const fights of [false, true]) {
      const { engine, gameUnits } = createEngineForQuickGame(
        setup,
        SEED,
        fights,
      );
      const { currentState } = engine
        .createInteractiveSession(
          setup.playerAdapted,
          setup.opponentAdapted,
          gameUnits,
        )
        .getSession();
      const { exit } = currentState.mission!;
      const grid = automaticQuickGame(setup, SEED, fights).engineConfig.grid!;
      const { radius } = game.scenario!.battlefield!.board;
      const away = scenarioType === 'ConvoyEscort' ? -radius : radius;
      for (const id of exit!.unitIds) {
        const start = currentState.units[id]!.position;
        // The road is made for the battle the player fights; a forecast with
        // hidden information starts on the usual row of the same map.
        if (fights || !hiddenInformation)
          expect(grid.hexes.get(coordToKey(start))!.terrain).toMatch(
            /road|bridge/,
          );
        const out = Array.from(grid.hexes.values()).filter(
          (hex) => hex.coord.r === away && /road|bridge/.test(hex.terrain),
        );
        expect(
          out.some(({ coord }) =>
            findPath({
              grid,
              start,
              end: coord,
              maxCost: Infinity,
              movementType: 'wheeled',
            }),
          ),
        ).toBe(true);
      }
    }
  },
);

it('has the same map for a repeat, and keeps it for another opponent', async () => {
  const game = setUp({ scenarioType: 'Annihilation' });
  const setup = await prepareQuickGameBattle(game);
  expect(hexes(automaticQuickGame(setup, SEED).engineConfig.grid)).toEqual(
    hexes(automaticQuickGame(setup, SEED).engineConfig.grid),
  );
  const again = quickGameBattlefield(
    game.scenarioConfig,
    game.scenario!.mapPreset.radius,
    NUMBER,
  );
  expect(again).toEqual(game.scenario!.battlefield);

  useQuickGameStore.getState().drawAnotherOpponent();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(useQuickGameStore.getState().game!.scenario!.battlefield).toEqual(
    game.scenario!.battlefield,
  );
});

it('stores only what a new map changes, and only on its own scenario', () => {
  const game = setUp();
  const { scenario, opponentForce, playerForce } = game;
  const next = quickGameBattlefield(
    game.scenarioConfig,
    scenario!.mapPreset.radius,
    7,
  )!;
  useQuickGameStore.getState().setBattlefield('another scenario', next);
  expect(useQuickGameStore.getState().game!.scenario).toBe(scenario);
  useQuickGameStore.getState().setBattlefield(scenario!.id, next);
  const after = useQuickGameStore.getState().game!;
  expect(after.scenario).toEqual({ ...scenario, battlefield: next });
  expect(after.opponentForce).toBe(opponentForce);
  expect(after.playerForce).toBe(playerForce);
});

it('keeps Start off until the chosen map is made', () => {
  expect(canStartGame(setUp({}, false))).toBe(false);
  expect(canStartGame(setUp())).toBe(true);
  expect(canStartGame(setUp({ battlefield: undefined }, false))).toBe(true);
});

it.each([
  ['without a convoy', 'Annihilation'],
  ['with a convoy', 'ConvoyRaid'],
] as const)(
  'fights a game without a generated map on its preset map and radius, %s',
  async (_name, scenarioType) => {
    const game = setUp({
      battlefield: undefined,
      biome: BiomeType.Forest,
      scenarioType,
    });
    const { mapPreset, generatedMap } = game.scenario!;
    const expected = createGridFromGeneratedMap(
      mapPreset.radius,
      withConvoyRoad(
        generatedMap!,
        mapPreset.radius,
        game.scenarioConfig,
        undefined,
      ),
    );
    const { engineConfig } = automaticQuickGame(
      await prepareQuickGameBattle(game),
      SEED,
    );
    expect(engineConfig.mapRadius).toBe(mapPreset.radius);
    expect(hexes(engineConfig.grid)).toEqual(hexes(expected));
  },
);

it('takes the smallest size that is not below the scenario’s', () => {
  expect([3, 5, 6, 8, 10, 12, 14, 17].map(quickGameMapRadius)).toEqual([
    5, 5, 8, 8, 12, 12, 17, 17,
  ]);
});

it('asks for plains modifiers and says the map, not the preset', () => {
  const game = setUp({ battlefield: { landform: 'hills' } });
  expect(game.scenario!.mapPreset.biome).toBe(BiomeType.Plains);
  expect(quickGameMapWords(game.scenario!)).toEqual({
    name: `Generated Map ${NUMBER}`,
    detail: 'Temperate Hills',
  });
  const preset = setUp({ battlefield: undefined });
  expect(quickGameMapWords(preset.scenario!)).toEqual({
    name: preset.scenario!.mapPreset.name,
    detail: preset.scenario!.mapPreset.biome,
  });
});

it('offers landforms that each make a map', () => {
  const offered = quickGameLandforms();
  expect(offered).toContain('plain');
  // Temperate ground has no crater field; its label is asked for directly.
  expect(quickGameLandformName('crater_field')).toBe('Crater Field');
  for (const landform of offered)
    expect(
      quickGameBattlefield(
        {
          ...createQuickGameInstance().scenarioConfig,
          battlefield: { landform },
        },
        12,
        NUMBER,
      )?.origin.recipe.site.landform,
    ).toBe(landform);
});
