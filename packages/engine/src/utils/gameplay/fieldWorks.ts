/**
 * Field works: ground that somebody dug. Today that is the infantry trench,
 * MegaMek's fortified hex (48fcb2f64, units/Terrains.java FORTIFIED). What it
 * does for infantry is in `toHit/targetCoverDefense.ts` and
 * `infantry/platoonDamage.ts`.
 */
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypeDefinitions';

/**
 * Nobody digs here (common/moves/MoveStep.java:465-472). MegaMek does not
 * name the bridge; a trench under its deck would read as one on it.
 */
const NO_TRENCH: ReadonlySet<TerrainType> = new Set([
  TerrainType.Water,
  TerrainType.Road,
  TerrainType.Pavement,
  TerrainType.Bridge,
  TerrainType.Building,
]);

export function trenchFits(
  features: readonly Pick<ITerrainFeature, 'type'>[],
): boolean {
  return !features.some(({ type }) => NO_TRENCH.has(type));
}
