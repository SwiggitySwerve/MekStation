/**
 * Water depth lookup for water cooling.
 *
 * `IHex.terrain` is a plain `string` at runtime — no structured
 * depth. Callers that want water cooling tag a hex as `'water'`,
 * `'water:1'`, or `'water:2'`. Everything else (e.g. `'clear'`,
 * `'woods'`) returns depth 0 for a zero water bonus.
 *
 * Bare `'water'` maps to depth 1 (knee-deep) per convention.
 */

import type {
  IHexCoordinate,
  IHexGrid,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

export function waterDepthAtPosition(
  grid: IHexGrid,
  position: IHexCoordinate,
): number {
  const key = `${position.q},${position.r}`;
  const hex = grid.hexes.get(key);
  if (!hex) return 0;
  return parseWaterDepth(hex.terrain);
}

/** How deep a unit in this terrain stands; ice or a bridge holds it up. */
export function standingWaterDepth(terrain: string): number {
  return isHeldAboveWater(terrainFeaturesFromString(terrain))
    ? 0
    : parseWaterDepth(terrain);
}

/** Whether ice or a bridge covers the water of the hex. */
export const isHeldAboveWater = (
  features: readonly ITerrainFeature[],
): boolean =>
  features.some(
    ({ type }) => type === TerrainType.Ice || type === TerrainType.Bridge,
  );

export function parseWaterDepth(terrain: string): number {
  if (terrain.startsWith('water')) {
    const [, level] = terrain.split(':');
    if (level === undefined) return 1;
    const depth = Number.parseInt(level, 10);
    return Number.isFinite(depth) && depth >= 0 ? depth : 0;
  }

  const waterFeature = terrainFeaturesFromString(terrain).find(
    (feature) => feature.type === TerrainType.Water,
  );
  return waterFeature?.level ?? 0;
}
