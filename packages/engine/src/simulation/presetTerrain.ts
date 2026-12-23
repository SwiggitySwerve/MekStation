/** Simulation adapters for the shared seeded scenario map and session grid. */
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';
import type { IMapPreset } from '@/types/scenario/ScenarioInterfaces';

import {
  centeredScenarioTiles,
  generateScenarioTerrainMap,
} from '@/utils/gameplay/scenarioTerrain';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

export { scenarioBiomeToTerrainBiome } from '@/utils/gameplay/scenarioTerrain';

export function generatePresetTerrainTiles(
  radius: number,
  preset: IMapPreset,
  seed: number,
): readonly IHexTerrain[] {
  return centeredScenarioTiles(
    radius,
    generateScenarioTerrainMap(preset, seed, radius),
  );
}

/**
 * Build an in-bounds axial `IHexGrid` of the given `radius` from a seeded
 * `IMapPreset`, reusing `createGridFromHexTerrain` so insertion order, feature
 * encoding, and elevation match session recovery exactly.
 */
export function createGridFromMapPreset(
  radius: number,
  preset: IMapPreset,
  seed: number,
): IHexGrid {
  return createGridFromHexTerrain(
    radius,
    generatePresetTerrainTiles(radius, preset, seed),
  );
}
