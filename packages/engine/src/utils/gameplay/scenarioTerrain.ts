/** Seeded scenario terrain shared by encounter creation and simulation.
 */
import type { IGeneratedMap, IHexTerrain } from '@/types/gameplay/TerrainTypes';

import {
  BiomeType,
  type IMapPreset,
} from '@/types/scenario/ScenarioInterfaces';

import type { BiomeType as TerrainBiomeType } from './terrainGeneratorTypes';

import { generateTerrainMap } from './terrainGenerator';

const TERRAIN_BIOME_BY_SCENARIO_BIOME: Record<BiomeType, TerrainBiomeType> = {
  [BiomeType.Arctic]: 'arctic',
  [BiomeType.Badlands]: 'temperate',
  [BiomeType.Desert]: 'desert',
  [BiomeType.Forest]: 'temperate',
  [BiomeType.Jungle]: 'jungle',
  [BiomeType.Mountains]: 'temperate',
  [BiomeType.Plains]: 'temperate',
  [BiomeType.Swamp]: 'temperate',
  [BiomeType.Urban]: 'urban',
  [BiomeType.Volcanic]: 'desert',
};

/**
 * Map a scenario `BiomeType` to the terrain generator's biome vocabulary.
 * The terrain generator recognises five base biomes; scenario biomes that
 * have no direct base-pass analogue fall back to the closest match. The
 * preset feature overlay carries the scenario-specific character regardless.
 */
export function scenarioBiomeToTerrainBiome(
  biome: BiomeType,
): TerrainBiomeType {
  return TERRAIN_BIOME_BY_SCENARIO_BIOME[biome] ?? 'temperate';
}

export function generateScenarioTerrainMap(
  preset: IMapPreset,
  seed: number,
  radius = preset.radius,
): IGeneratedMap {
  const dimension = radius * 2 + 1;
  return generateTerrainMap(preset, {
    width: dimension,
    height: dimension,
    biome: scenarioBiomeToTerrainBiome(preset.biome),
    seed,
  });
}

/** Translate rectangular generator coordinates to a board centered at (0, 0).
 * The session grid clips the corners outside the axial radius.
 */
export function centeredScenarioTiles(
  radius: number,
  generatedMap: IGeneratedMap,
): readonly IHexTerrain[] {
  return generatedMap.grid.map((tile) => ({
    ...tile,
    coordinate: {
      q: tile.coordinate.q - radius,
      r: tile.coordinate.r - radius,
    },
  }));
}

/** Hexes counted from the middle as a generated map, which counts from a corner. */
export function generatedMapOfHexes(
  hexes: readonly IHexTerrain[],
  radius: number,
): IGeneratedMap {
  return {
    presetId: 'battlefield',
    grid: hexes.map((tile) => ({
      ...tile,
      coordinate: {
        q: tile.coordinate.q + radius,
        r: tile.coordinate.r + radius,
      },
    })),
  };
}
