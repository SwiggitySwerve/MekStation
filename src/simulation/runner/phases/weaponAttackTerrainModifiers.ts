import type {
  IHexCoordinate,
  IHexGrid,
  IToHitModifierDetail,
} from '@/types/gameplay';
import type { ILOSResult } from '@/utils/gameplay/lineOfSight';

import { coordToKey } from '@/utils/gameplay/hexMath';
export { terrainFeaturesAt as targetTerrainFeatures } from '@/utils/gameplay/sessionTerrain';
import {
  calculateInterveningTerrainModifier,
  calculateTargetTerrainModifierFromHex,
} from '@/utils/gameplay/toHit';

export function calculateInterveningTerrainToHitModifier(
  grid: IHexGrid | undefined,
  losResult: ILOSResult | undefined,
): IToHitModifierDetail | null {
  if (!grid || !losResult?.hasLOS) return null;

  return calculateInterveningTerrainModifier(
    losResult.interveningTerrainEffects,
  );
}

export function calculateTargetTerrainToHitModifier(
  grid: IHexGrid | undefined,
  targetPosition: IHexCoordinate,
  target?: Parameters<typeof calculateTargetTerrainModifierFromHex>[1],
): IToHitModifierDetail | null {
  if (!grid) return null;

  return calculateTargetTerrainModifierFromHex(
    grid.hexes.get(coordToKey(targetPosition)),
    target,
  );
}
