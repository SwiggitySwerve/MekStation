/**
 * Shared terrain movement-cost rules: the primary terrain feature of a hex and
 * the MP cost to enter it, free of rendering imports.
 */

import type { IHex, IHexTerrain, MovementTravelMode } from '@/types/gameplay';

import { TERRAIN_LAYER_ORDER } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';
import { TERRAIN_PROPERTIES } from '@/types/gameplay/TerrainTypes';
import { foliageLevel } from '@/utils/gameplay/foliage';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

function getPrimaryTerrainFeatureFromFeatures(
  features: readonly { type: TerrainType; level: number }[],
): { type: TerrainType; level: number } | null {
  const [primary] = [...features].sort(
    (a, b) => TERRAIN_LAYER_ORDER[b.type] - TERRAIN_LAYER_ORDER[a.type],
  );
  return primary ?? null;
}

/**
 * Get the primary terrain feature (highest layer order) for a hex.
 *
 * When a hex carries multiple stacked features (e.g. woods over rough), the one
 * drawn on top (highest `TERRAIN_LAYER_ORDER`) is treated as the primary
 * feature for cost / cover purposes. Returns `null` for an empty or absent hex.
 */
export function getPrimaryTerrainFeature(
  terrain: IHexTerrain | undefined,
): { type: TerrainType; level: number } | null {
  return getPrimaryTerrainFeatureFromFeatures(terrain?.features ?? []);
}

export function getPrimaryTerrainFeatureFromTerrainTag(
  terrainTag: string | undefined,
): { type: TerrainType; level: number } | null {
  return getPrimaryTerrainFeatureFromFeatures(
    terrainFeaturesFromString(terrainTag ?? ''),
  );
}

/**
 * Per-motive, per-level MP cost modifier for entering a single terrain
 * feature.
 *
 * Mirrors MegaMek `Terrain.movementCost` (audit 2026-06-09 C-3): the static
 * `TERRAIN_PROPERTIES` table carries the base per-motive cells, and the
 * level-dependent branches MegaMek encodes in code are applied here — ultra
 * rough (level 2) and ultra rubble (level 6) cost 2 instead of 1 for every
 * motive that pays at all, and level-2 deep snow charges every motive 1
 * except hover/WiGE (airborne VTOL never pays ground terrain). Motives not
 * listed in a table row default to 0.
 */
export function getTerrainFeatureMovementCostModifier(
  feature: { type: TerrainType; level: number },
  movementType: MovementTravelMode,
): number {
  const base =
    TERRAIN_PROPERTIES[feature.type]?.movementCostModifier[movementType] ?? 0;
  switch (feature.type) {
    case TerrainType.Rough:
      // MegaMek Terrain.movementCost ROUGH: level 2 ("ultra rough") costs 2.
      return feature.level >= 2 && base > 0 ? base + 1 : base;
    case TerrainType.Jungle:
      // MegaMek Terrain.movementCost JUNGLE: its level plus 1.
      return base > 0 ? base - 1 + foliageLevel(feature) : base;
    case TerrainType.Rubble:
      // MegaMek Terrain.movementCost RUBBLE: level 6 ("ultra rubble") costs 2.
      return feature.level >= 6 && base > 0 ? base + 1 : base;
    case TerrainType.Snow:
      // MegaMek Terrain.movementCost SNOW: level 2 (deep snow) charges every
      // motive 1 except hover/WiGE; level 1 falls through to the table.
      if (feature.level >= 2) {
        return movementType === 'hover' ||
          movementType === 'wige' ||
          movementType === 'vtol'
          ? 0
          : 1;
      }
      return base;
    default:
      return base;
  }
}

/**
 * Movement-point cost to enter a hex whose primary feature this is: open ground
 * costs 1 and the feature adds its level-aware walk modifier (heavy woods makes
 * 3). A simplification of the rules engine's full per-feature sum, used as the
 * edge weight of the AI terrain-cost pathfinder.
 */
function primaryFeatureMovementCost(
  feature: { type: TerrainType; level: number } | null,
): number {
  if (!feature) return 1;
  return 1 + getTerrainFeatureMovementCostModifier(feature, 'walk');
}

/** Cost to enter a hex given its terrain features. */
export function getTerrainMovementCost(
  terrain: IHexTerrain | undefined,
): number {
  return primaryFeatureMovementCost(getPrimaryTerrainFeature(terrain));
}

/**
 * Cost to enter a grid hex, derived from its `IHex.terrain` string tag. An
 * absent or unrecognised tag costs 1, like open ground.
 */
export function getHexMovementCostFromTerrainTag(
  hex: IHex | undefined,
): number {
  return primaryFeatureMovementCost(
    getPrimaryTerrainFeatureFromTerrainTag(hex?.terrain),
  );
}
