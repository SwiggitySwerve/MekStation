import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

/** Woods stand two levels high; the map does not record it per hex. */
const FOLIAGE_LEVEL = 2;

function highest(
  features: readonly ITerrainFeature[],
  ...types: readonly TerrainType[]
): number {
  return Math.max(
    0,
    ...features
      .filter(({ type }) => types.includes(type))
      .map(({ level }) => level),
  );
}

/**
 * The lowest altitude a flying unit can sink to in its hex: on a roof, on a
 * bridge it is not below, above the trees, and 1 above water unless it can
 * land there (Entity.canGoDown, Entity.java:3037-3083, MegaMek 48fcb2f64).
 */
export function lowestAltitude(
  features: readonly ITerrainFeature[],
  altitude: number,
  landsOnWater = false,
): number {
  const depth = highest(features, TerrainType.Water);
  const bridge = highest(features, TerrainType.Bridge);
  const building = highest(features, TerrainType.Building);
  const wooded = features.some(
    ({ type }) =>
      type === TerrainType.LightWoods || type === TerrainType.HeavyWoods,
  );
  return Math.max(
    0,
    altitude >= bridge ? bridge : 0,
    wooded ? FOLIAGE_LEVEL - depth + 1 : 0,
    depth > 0 && !landsOnWater ? 1 : 0,
    building > 0 ? building - depth : 0,
  );
}
