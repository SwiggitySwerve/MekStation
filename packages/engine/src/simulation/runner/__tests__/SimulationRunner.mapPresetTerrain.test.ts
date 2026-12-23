/** @spec openspec/specs/simulation-system/spec.md */
import type { IGameCreatedPayload, IHex, IHexGrid } from '@/types/gameplay';
import type { IMapPreset } from '@/types/scenario/ScenarioInterfaces';

import {
  DESERT_CANYON,
  DENSE_FOREST,
  INDUSTRIAL_COMPLEX,
  MARSHLAND,
  OPEN_PLAINS,
} from '@/constants/scenario/mapPresets';
import { hexTerrainSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { StandStillAIPlayer } from '@/simulation/ai/StandStillAIPlayer';
import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { BiomeType } from '@/types/scenario/ScenarioInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import {
  createGridFromHexTerrain,
  createMinimalGrid as createSessionMinimalGrid,
  createRecoveredGridFromSession,
  recordedSessionGrid,
} from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { ISimulationConfig } from '../../core/types';

import {
  ScenarioGenerator,
  createDefaultTerrainWeights,
  createDefaultUnitWeights,
} from '../../generator/ScenarioGenerator';
import {
  createGridFromMapPreset,
  scenarioBiomeToTerrainBiome,
} from '../../presetTerrain';
import { SimulationRunner } from '../SimulationRunner';
import {
  createMinimalGrid,
  createRunnerBoard,
} from '../SimulationRunnerSupport';

function snapshotGridTerrain(grid: IHexGrid): {
  readonly radius: number;
  readonly entries: readonly (readonly [
    string,
    Pick<IHex, 'coord' | 'terrain' | 'elevation'>,
  ])[];
} {
  return {
    radius: grid.config.radius,
    entries: Array.from(grid.hexes.entries()).map(([key, hex]) => [
      key,
      {
        coord: { ...hex.coord },
        terrain: hex.terrain,
        elevation: hex.elevation,
      },
    ]),
  };
}

function expectGridTerrainIdentical(
  actual: IHexGrid,
  expected: IHexGrid,
): void {
  expect(snapshotGridTerrain(actual)).toEqual(snapshotGridTerrain(expected));
}

function makeConfig(
  overrides: Partial<ISimulationConfig> = {},
): ISimulationConfig {
  return {
    seed: 909,
    turnLimit: 1,
    unitCount: { player: 1, opponent: 1 },
    mapRadius: 5,
    ...overrides,
  };
}

function runWithGridObserver(config: ISimulationConfig): {
  readonly result: ReturnType<SimulationRunner['run']>;
  readonly initialMoveGrid: IHexGrid;
  readonly attackGrid: IHexGrid | undefined;
  readonly firstRandomDraw: number;
} {
  let initialMoveGrid: IHexGrid | undefined;
  let attackGrid: IHexGrid | undefined;
  let firstRandomDraw = Number.NaN;

  const runner = new SimulationRunner(
    config.seed,
    undefined,
    undefined,
    (random) => {
      firstRandomDraw = random.next();
      const base = new StandStillAIPlayer();
      const observer: IAIPlayer = {
        evaluateRetreat: (unit, session) => base.evaluateRetreat(unit, session),
        playMovementPhase: (unit, grid, capability, allUnits) => {
          if (!initialMoveGrid) {
            initialMoveGrid = {
              config: { ...grid.config },
              hexes: new Map(
                Array.from(grid.hexes.entries()).map(([k, hex]) => [
                  k,
                  { ...hex, coord: { ...hex.coord } },
                ]),
              ),
            };
          }
          return base.playMovementPhase(unit, grid, capability, allUnits);
        },
        playAttackPhase: (attacker, allUnits, _lanceContext, grid) => {
          if (!attackGrid && grid) {
            attackGrid = {
              config: { ...grid.config },
              hexes: new Map(
                Array.from(grid.hexes.entries()).map(([k, hex]) => [
                  k,
                  { ...hex, coord: { ...hex.coord } },
                ]),
              ),
            };
          }
          return base.playAttackPhase(attacker, allUnits);
        },
        playPhysicalAttackPhase: (attacker, targets, options) =>
          base.playPhysicalAttackPhase(attacker, targets, options),
      };
      return observer;
    },
  );

  const result = runner.run(config);
  if (!initialMoveGrid) {
    throw new Error('Expected movement phase to observe the runner grid');
  }
  return { result, initialMoveGrid, attackGrid, firstRandomDraw };
}

describe('SimulationRunner opt-in mapPreset terrain and GameCreated.hexTerrain', () => {
  it('reuses sessionTerrain.createMinimalGrid with identical hexes and insertion order', () => {
    for (const radius of [0, 1, 4]) {
      const runnerGrid = createMinimalGrid(radius);
      const sessionGrid = createSessionMinimalGrid(radius);
      expect(runnerGrid.config).toEqual(sessionGrid.config);
      expect(Array.from(runnerGrid.hexes.entries())).toEqual(
        Array.from(sessionGrid.hexes.entries()),
      );
    }
  });

  it('keeps omitted mapPreset flat without GameCreated.hexTerrain', () => {
    const config = makeConfig({ seed: 42, mapRadius: 4 });
    const { result, initialMoveGrid } = runWithGridObserver(config);

    expect(result.events[0].type).toBe(GameEventType.GameCreated);
    const payload = result.events[0].payload as IGameCreatedPayload;
    expect(Object.hasOwn(payload, 'hexTerrain')).toBe(false);
    expectGridTerrainIdentical(initialMoveGrid, createSessionMinimalGrid(4));

    const initialSession = hydrateGameSessionFromEvents(
      result.events[0].gameId,
      [result.events[0]],
    );
    expect(recordedSessionGrid(initialSession)).toBeUndefined();
  });

  it('builds a live seeded preset grid and stamps GameCreated.hexTerrain matching recovery', () => {
    const config = makeConfig({
      seed: 909,
      mapRadius: 6,
      mapPreset: INDUSTRIAL_COMPLEX,
    });
    const { result, initialMoveGrid, attackGrid } = runWithGridObserver(config);
    const expectedGrid = createGridFromMapPreset(
      config.mapRadius,
      INDUSTRIAL_COMPLEX,
      config.seed,
    );

    expectGridTerrainIdentical(initialMoveGrid, expectedGrid);
    if (attackGrid) {
      expectGridTerrainIdentical(attackGrid, expectedGrid);
    }

    const payload = result.events[0].payload as IGameCreatedPayload;
    expect(payload.hexTerrain).toBeDefined();
    expect(payload.hexTerrain!.length).toBeGreaterThan(0);

    // Every emitted tile must be in-bounds, schema-valid, and non-default.
    for (const tile of payload.hexTerrain!) {
      expect(hexTerrainSchema.safeParse(tile).success).toBe(true);
      const { q, r } = tile.coordinate;
      expect(Math.abs(q)).toBeLessThanOrEqual(config.mapRadius);
      expect(Math.abs(r)).toBeLessThanOrEqual(config.mapRadius);
      expect(Math.abs(q + r)).toBeLessThanOrEqual(config.mapRadius);
      const isDefaultClear =
        tile.elevation === 0 &&
        tile.features.every(
          (feature) =>
            feature.type === TerrainType.Clear &&
            feature.level === 0 &&
            feature.buildingId === undefined &&
            feature.constructionFactor === undefined &&
            feature.isOnFire === undefined &&
            feature.isFrozen === undefined,
        );
      expect(isDefaultClear).toBe(false);
    }

    // Preserves full urban features (buildingId metadata) AND non-zero elevations.
    const allFeatures = payload.hexTerrain!.flatMap((tile) => tile.features);
    expect(
      allFeatures.some(
        (feature) =>
          feature.type === TerrainType.Building &&
          typeof feature.buildingId === 'string' &&
          feature.buildingId.startsWith('building-'),
      ),
    ).toBe(true);
    expect(payload.hexTerrain!.some((tile) => tile.elevation > 0)).toBe(true);

    // Live grid vs recovered grid equality (hexes, features, elevations, insertion order).
    const fromPayload = createGridFromHexTerrain(
      config.mapRadius,
      payload.hexTerrain!,
    );
    expectGridTerrainIdentical(fromPayload, initialMoveGrid);

    const hydratedSession = hydrateGameSessionFromEvents(
      result.events[0].gameId,
      [result.events[0]],
    );
    const recoveredGrid = createRecoveredGridFromSession(hydratedSession);
    expectGridTerrainIdentical(recoveredGrid, initialMoveGrid);

    const detachedGrid = recordedSessionGrid(hydratedSession);
    expect(detachedGrid).toBeDefined();
    expectGridTerrainIdentical(detachedGrid!, initialMoveGrid);
  });

  it('preserves woods, water, and elevation across distinct biomes and seeds', () => {
    const forest = runWithGridObserver(
      makeConfig({ seed: 101, mapRadius: 6, mapPreset: DENSE_FOREST }),
    );
    const marsh = runWithGridObserver(
      makeConfig({ seed: 101, mapRadius: 6, mapPreset: MARSHLAND }),
    );
    const canyon = runWithGridObserver(
      makeConfig({ seed: 101, mapRadius: 6, mapPreset: DESERT_CANYON }),
    );
    const forestOtherSeed = runWithGridObserver(
      makeConfig({ seed: 202, mapRadius: 6, mapPreset: DENSE_FOREST }),
    );
    const forestRepeat = runWithGridObserver(
      makeConfig({ seed: 101, mapRadius: 6, mapPreset: DENSE_FOREST }),
    );

    const forestTerrain = (
      forest.result.events[0].payload as IGameCreatedPayload
    ).hexTerrain!;
    const marshTerrain = (marsh.result.events[0].payload as IGameCreatedPayload)
      .hexTerrain!;
    const canyonTerrain = (
      canyon.result.events[0].payload as IGameCreatedPayload
    ).hexTerrain!;
    const forestOtherTerrain = (
      forestOtherSeed.result.events[0].payload as IGameCreatedPayload
    ).hexTerrain!;
    const forestRepeatTerrain = (
      forestRepeat.result.events[0].payload as IGameCreatedPayload
    ).hexTerrain!;

    expect(
      forestTerrain.some((tile) =>
        tile.features.some((f) => f.type === TerrainType.HeavyWoods),
      ),
    ).toBe(true);
    expect(
      marshTerrain.some((tile) =>
        tile.features.some((f) => f.type === TerrainType.Water && f.level >= 1),
      ),
    ).toBe(true);
    expect(canyonTerrain.some((tile) => tile.elevation >= 1)).toBe(true);

    // Deterministic for same seed/preset; distinct across seeds and presets.
    expect(forestRepeatTerrain).toEqual(forestTerrain);
    expect(forestOtherTerrain).not.toEqual(forestTerrain);
    expect(canyonTerrain).not.toEqual(forestTerrain);
  });

  it('does not consume extra draws from SimulationRunner random when mapPreset is set', () => {
    const flat = runWithGridObserver(makeConfig({ seed: 777, mapRadius: 5 }));
    const preset = runWithGridObserver(
      makeConfig({ seed: 777, mapRadius: 5, mapPreset: INDUSTRIAL_COMPLEX }),
    );
    expect(preset.firstRandomDraw).toBe(flat.firstRandomDraw);
  });

  it('preserves a radius-zero terrain tile and records non-zero elevations on a playable empty-feature preset', () => {
    const emptyPreset: IMapPreset = {
      ...OPEN_PLAINS,
      id: 'test_empty_plains',
      biome: BiomeType.Plains,
      features: [],
    };
    const single = makeConfig({
      seed: 42,
      mapRadius: 0,
      mapPreset: emptyPreset,
    });
    const { seededHexTerrain } = createRunnerBoard(single);
    expect(seededHexTerrain).toHaveLength(1);
    expect(seededHexTerrain![0].coordinate).toEqual({ q: 0, r: 0 });
    expect(seededHexTerrain![0].elevation).toBeGreaterThan(0);
    expect(() => new SimulationRunner(single.seed).run(single)).toThrow();
    const { result, initialMoveGrid } = runWithGridObserver({
      ...single,
      mapRadius: 1,
    });
    const payload = result.events[0].payload as IGameCreatedPayload;
    expect(payload.hexTerrain?.some((tile) => tile.elevation > 0)).toBe(true);

    const recovered = createRecoveredGridFromSession(
      hydrateGameSessionFromEvents(result.events[0].gameId, [result.events[0]]),
    );
    expectGridTerrainIdentical(recovered, initialMoveGrid);
  });

  it('maps every scenario BiomeType deterministically to a terrain generator biome', () => {
    expect(scenarioBiomeToTerrainBiome(BiomeType.Desert)).toBe('desert');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Volcanic)).toBe('desert');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Arctic)).toBe('arctic');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Urban)).toBe('urban');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Jungle)).toBe('jungle');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Plains)).toBe('temperate');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Forest)).toBe('temperate');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Badlands)).toBe('temperate');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Swamp)).toBe('temperate');
    expect(scenarioBiomeToTerrainBiome(BiomeType.Mountains)).toBe('temperate');
  });

  it('agrees with ScenarioGenerator.generatePresetTerrain on primary terrain while retaining elevation and buildingId', () => {
    const generator = new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    );
    const radius = 6;
    const seed = 909;
    const flatTagMap = generator.generatePresetTerrain(
      radius,
      INDUSTRIAL_COMPLEX,
      seed,
    );
    const fullGrid = createGridFromMapPreset(radius, INDUSTRIAL_COMPLEX, seed);

    let sawBuildingId = false;
    let sawElevation = false;
    fullGrid.hexes.forEach((hex, key) => {
      const features = terrainFeaturesFromString(hex.terrain);
      const primaryType = features[0]?.type ?? TerrainType.Clear;
      expect(primaryType).toBe(flatTagMap.get(key));
      if (features.some((f) => typeof f.buildingId === 'string')) {
        sawBuildingId = true;
      }
      if (hex.elevation > 0) {
        sawElevation = true;
      }
    });
    expect(sawBuildingId).toBe(true);
    expect(sawElevation).toBe(true);
  });

  it('completes a default BotPlayer simulation cleanly on a preset board', () => {
    const config = makeConfig({
      seed: 314,
      turnLimit: 3,
      unitCount: { player: 2, opponent: 2 },
      mapRadius: 6,
      mapPreset: DENSE_FOREST,
    });
    const result = new SimulationRunner(config.seed).run(config);
    const payload = result.events[0].payload as IGameCreatedPayload;

    expect(result.events[0].type).toBe(GameEventType.GameCreated);
    expect(payload.hexTerrain).toBeDefined();
    expect(payload.hexTerrain!.length).toBeGreaterThan(0);
    expect(result.events[result.events.length - 1].type).toBe(
      GameEventType.GameEnded,
    );
  });
});
