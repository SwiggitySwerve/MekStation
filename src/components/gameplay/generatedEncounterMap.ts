/** The encounter map closest to a generated scenario's map preset. */
import type { IMapConfiguration } from '@/types/encounter';
import type { IMapPreset } from '@/types/scenario';

import { TerrainPreset } from '@/types/encounter';
import { BiomeType } from '@/types/scenario';
import { titleWords } from '@/utils/formatting/titleWords';

/** The map radii a player can pick, in hexes. */
export const MAP_RADIUS_OPTIONS = [5, 8, 12, 17] as const;

/** The sizes as a select offers them, with each size's hex count. */
export const MAP_RADIUS_SELECT_OPTIONS = MAP_RADIUS_OPTIONS.map((radius) => ({
  value: String(radius),
  label: `${radius} (${1 + 3 * radius * (radius + 1)} hexes)`,
}));

/** The ready-made terrains as a select offers them. */
export const TERRAIN_PRESET_OPTIONS = Object.values(TerrainPreset).map(
  (preset) => ({ value: preset, label: titleWords(preset) }),
);

/** An encounter map has no sand, ice, water or lava; those are open ground. */
const TERRAIN_BY_BIOME: Readonly<Record<BiomeType, TerrainPreset>> = {
  [BiomeType.Plains]: TerrainPreset.Clear,
  [BiomeType.Desert]: TerrainPreset.Clear,
  [BiomeType.Arctic]: TerrainPreset.Clear,
  [BiomeType.Forest]: TerrainPreset.LightWoods,
  [BiomeType.Swamp]: TerrainPreset.LightWoods,
  [BiomeType.Jungle]: TerrainPreset.HeavyWoods,
  [BiomeType.Urban]: TerrainPreset.Urban,
  [BiomeType.Badlands]: TerrainPreset.Rough,
  [BiomeType.Mountains]: TerrainPreset.Rough,
  [BiomeType.Volcanic]: TerrainPreset.Rough,
};

export function generatedEncounterMap({
  biome,
  radius,
}: Pick<IMapPreset, 'biome' | 'radius'>): Pick<
  IMapConfiguration,
  'radius' | 'terrain'
> {
  return {
    // The smallest size the map editor offers that holds the preset.
    radius:
      MAP_RADIUS_OPTIONS.find((option) => option >= radius) ??
      Math.max(...MAP_RADIUS_OPTIONS),
    terrain: TERRAIN_BY_BIOME[biome],
  };
}
