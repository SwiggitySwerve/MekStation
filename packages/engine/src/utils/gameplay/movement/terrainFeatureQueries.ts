import type {
  IHexCoordinate,
  IHexGrid,
  IVehicleCombatState,
} from '@/types/gameplay';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { foliageLevel } from '@/utils/gameplay/foliage';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { ULTRA_RUBBLE_MINIMUM_LEVEL } from '@/utils/gameplay/pilotingSkillRolls/environmentFactories';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

/**
 * What the ground adds to a 'Mech's piloting check in its own hex (MegaMek
 * 48fcb2f64, Terrain.java:310-384, for the terrain this game has); a Forest
 * Ranger takes 1 less in jungle (Entity.java:13600). A 'Mech on
 * a bridge is above the ground (Entity.java:13624).
 */
export function terrainPilotingModifier(
  terrainFeatures: readonly ITerrainFeature[],
  abilities: readonly string[] | undefined,
): number {
  if (hasTerrainFeature(terrainFeatures, TerrainType.Bridge)) return 0;
  return terrainFeatures.reduce((sum, feature) => {
    const { type, level } = feature;
    if (level <= 0) return sum;
    switch (type) {
      case TerrainType.Jungle:
        return (
          sum +
          foliageLevel(feature) -
          (hasSPA(abilities ?? [], 'tm_forest_ranger') ? 1 : 0)
        );
      case TerrainType.Ice:
        return sum + 4;
      case TerrainType.Sand:
      case TerrainType.Mud:
      case TerrainType.Swamp:
      case TerrainType.HeavyIndustrial:
        return sum + 1;
      case TerrainType.Snow:
        return level === 2 ? sum + 1 : sum;
      case TerrainType.Rubble:
        return level >= ULTRA_RUBBLE_MINIMUM_LEVEL ? sum + 1 : sum;
      default:
        return sum;
    }
  }, 0);
}

/**
 * The ground's modifier to a vehicle's driving roll: swamp costs a vehicle 2,
 * and a hovercraft or WiGE (`floats`) takes nothing from ice or mud (MegaMek
 * 48fcb2f64 Terrain.java:342-378).
 */
export function vehicleTerrainModifier(
  terrainFeatures: readonly ITerrainFeature[],
  floats: boolean,
  abilities: readonly string[] | undefined,
): number {
  const felt = floats
    ? terrainFeatures.filter(
        ({ type }) => type !== TerrainType.Ice && type !== TerrainType.Mud,
      )
    : terrainFeatures;
  return (
    terrainPilotingModifier(felt, abilities) +
    (hasTerrainFeature(terrainFeatures, TerrainType.Swamp) ? 1 : 0)
  );
}

/**
 * What the ground under a vehicle adds to its driving roll: nothing in the air
 * (Entity.java:13623-13627), and 1 for thin snow under wheels
 * (Tank.java:1494-1499).
 */
export function drivingGroundModifier(
  { motionType, altitude = 0 }: IVehicleCombatState,
  terrainFeatures: readonly ITerrainFeature[],
  abilities: readonly string[] | undefined,
): number {
  if (altitude > 0) return 0;
  const thinSnow =
    motionType === GroundMotionType.WHEELED &&
    terrainFeatures.some(
      ({ type, level }) => type === TerrainType.Snow && level === 1,
    );
  const floats =
    motionType === GroundMotionType.HOVER ||
    motionType === GroundMotionType.WIGE;
  return (
    vehicleTerrainModifier(terrainFeatures, floats, abilities) +
    (thinSnow ? 1 : 0)
  );
}

/** Terrain-feature queries shared by the movement and displacement PSR producers. */

export function terrainAt(
  grid: IHexGrid,
  coord: IHexCoordinate | undefined,
): string | undefined {
  if (!coord) return undefined;
  return grid.hexes.get(coordToKey(coord))?.terrain;
}

export function terrainFeaturesFromTag(
  tag: string | undefined,
): readonly ITerrainFeature[] {
  if (!tag) return [];
  return terrainFeaturesFromString(tag);
}

export function hasTerrainFeature(
  terrainFeatures: readonly ITerrainFeature[],
  terrainType: TerrainType,
): boolean {
  return terrainFeatures.some(
    (feature) => feature.type === terrainType && feature.level > 0,
  );
}

export function waterDepthFromFeatures(
  terrainFeatures: readonly ITerrainFeature[],
): number | undefined {
  const water = terrainFeatures.find(
    (feature) => feature.type === TerrainType.Water,
  );
  if (!water) return undefined;
  return Math.max(1, water.level);
}

export function terrainLevelFromFeatures(
  terrainFeatures: readonly ITerrainFeature[],
  terrainType: TerrainType,
): number | undefined {
  const feature = terrainFeatures.find((entry) => entry.type === terrainType);
  if (!feature) return undefined;
  return Math.max(1, feature.level);
}

export function hasOverloadedBuildingFeature(
  terrainFeatures: readonly ITerrainFeature[],
  unitTonnage: number | undefined,
): boolean {
  if (unitTonnage === undefined || !Number.isFinite(unitTonnage)) return false;

  const building = terrainFeatures.find(
    (feature) =>
      feature.type === TerrainType.Building &&
      feature.level > 0 &&
      feature.constructionFactor !== undefined &&
      Number.isFinite(feature.constructionFactor),
  );
  if (!building || building.constructionFactor === undefined) return false;

  return unitTonnage > building.constructionFactor;
}
