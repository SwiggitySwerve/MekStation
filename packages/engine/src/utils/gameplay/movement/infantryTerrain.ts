/**
 * Terrain rules for platoons and squads. Foot-bound infantry are the ones on
 * the 'infantry' terrain profile; mechanized ones are a tracked, wheeled or
 * hover mover with the infantry road-bonus profile.
 */
import type { IHexCoordinate } from '@/types/gameplay';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import type { IMovementCostContext } from './costContext';
import type { UnitMovementType } from './types';

import { hasDirectionalCliffTopTowards } from './cliffTerrain';

/** Whether the mover is infantry that walks or jumps on its own terms. */
function isFootBound(
  movementType: UnitMovementType,
  context: IMovementCostContext,
): boolean {
  return (
    context.movementTerrainProfile === 'infantry' &&
    (movementType === 'walk' ||
      movementType === 'run' ||
      movementType === 'jump')
  );
}

/** Whether the mover is a mechanized platoon that drives or hovers. */
function isMechanized(
  movementType: UnitMovementType,
  context: IMovementCostContext,
): boolean {
  return (
    context.pavementRoadBonusProfile === 'tacops_infantry' &&
    (movementType === 'tracked' ||
      movementType === 'wheeled' ||
      movementType === 'hover')
  );
}

/** Whether a mechanized motive cannot cross this feature. */
function stopsVehicleInfantry(
  { type, level }: ITerrainFeature,
  movementType: UnitMovementType,
): boolean {
  const wheeled = movementType === 'wheeled';
  switch (type) {
    case TerrainType.LightWoods:
      return movementType !== 'tracked';
    case TerrainType.HeavyWoods:
      return true;
    case TerrainType.Rough:
      return wheeled || level >= 2;
    case TerrainType.Rubble:
      return wheeled || level >= 6;
    case TerrainType.Snow:
      return wheeled && level >= 2;
    default:
      return false;
  }
}

/**
 * Why infantry may not enter a hex: water for those on foot (a beast wades as
 * deep as it can, ConvInfantry.java:1953) or landed from flight, and each
 * mechanized motive's terrain unless a road or bridge crosses it (MegaMek
 * 48fcb2f64, ConvInfantry.java:1861-1958, BattleArmor.java:1972).
 */
export function infantryEntryBlockedReason(input: {
  readonly movementType: UnitMovementType;
  readonly terrain: {
    readonly terrainFeatures: readonly ITerrainFeature[];
    readonly hasPavementSurfaceFeature: boolean;
    readonly hasSurfaceIce: boolean;
    readonly waterLevel: number;
  };
  readonly context: IMovementCostContext;
}): string | undefined {
  const { movementType, terrain, context } = input;
  if (terrain.hasPavementSurfaceFeature) return undefined;
  if (
    (isFootBound(movementType, context) || context.landedInfantry) &&
    terrain.waterLevel > (context.infantryTraits?.mount?.maxWaterDepth ?? 0) &&
    !terrain.hasSurfaceIce &&
    !context.waterCapability?.fullyAmphibious
  ) {
    return 'Water blocks infantry movement';
  }
  if (
    isMechanized(movementType, context) &&
    terrain.terrainFeatures.some((feature) =>
      stopsVehicleInfantry(feature, movementType),
    )
  ) {
    return 'Terrain blocks mechanized infantry';
  }
  return undefined;
}

/**
 * The MP a feature adds for infantry where it differs from the general table,
 * else `undefined` (MegaMek 48fcb2f64, Terrain.java:404-690 `movementCost`,
 * MoveStep.java:3601-3625). A large beast pays extra for a building hex.
 */
export function infantryFeatureCost(
  { type, level }: ITerrainFeature,
  movementType: UnitMovementType,
  context: IMovementCostContext,
): number | undefined {
  const onFoot = isFootBound(movementType, context);
  if (!onFoot && !isMechanized(movementType, context)) return undefined;
  const softGround = onFoot || movementType === 'wheeled' ? 1 : 0;
  switch (type) {
    case TerrainType.Swamp:
      return movementType === 'hover' ? 0 : 2;
    case TerrainType.Sand:
      return softGround;
    case TerrainType.Snow:
      return level >= 2 ? undefined : softGround;
    case TerrainType.Building:
      return onFoot
        ? (context.infantryTraits?.mount?.buildingMP ?? 0)
        : undefined;
    case TerrainType.HeavyIndustrial:
      return 0;
    default:
      return undefined;
  }
}

/**
 * Infantry neither climb nor descend a sheer cliff, except along a road or in
 * flight (MegaMek 48fcb2f64, MoveStep.java:4032-4040).
 */
export function infantryCliffBlockedReason(input: {
  readonly movementType: UnitMovementType;
  readonly context: IMovementCostContext;
  readonly fromCoord: IHexCoordinate;
  readonly toCoord: IHexCoordinate;
  readonly fromTerrainFeatures: readonly ITerrainFeature[];
  readonly toTerrainFeatures: readonly ITerrainFeature[];
  readonly elevationDelta: number;
  readonly hasPavementSurfaceFeature: boolean;
}): string | undefined {
  const { movementType, context, fromCoord, toCoord, elevationDelta } = input;
  if (
    movementType === 'jump' ||
    elevationDelta === 0 ||
    input.hasPavementSurfaceFeature ||
    !(isFootBound(movementType, context) || isMechanized(movementType, context))
  ) {
    return undefined;
  }
  const sheer =
    elevationDelta > 0
      ? hasDirectionalCliffTopTowards(
          input.toTerrainFeatures,
          toCoord,
          fromCoord,
        )
      : hasDirectionalCliffTopTowards(
          input.fromTerrainFeatures,
          fromCoord,
          toCoord,
        );
  return sheer ? 'Infantry cannot cross a sheer cliff' : undefined;
}
