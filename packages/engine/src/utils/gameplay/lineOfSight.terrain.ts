import type {
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import {
  type ITerrainFeature,
  TERRAIN_PROPERTIES,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

import type {
  ILOSCalculationOptions,
  ILOSDamageableCoverProvider,
  ILOSUnitOccupantState,
  LOSDamageableBuildingClass,
  LOSDamageableCoverSide,
  LOSDensityFamily,
  ISameBuildingContext,
} from './lineOfSight.types';

import { coordToKey } from './hexMath';
import { terrainBlocksNonDiagramLOS } from './lineOfSight.geometry';
import { terrainFeaturesFromString } from './terrainEncoding';
import { isDropShipUnit, isGroundedUnit } from './unitFootprint';

export {
  groundedDropShipFootprint,
  isDropShipUnit,
  isGroundedUnit,
} from './unitFootprint';

export const GROUNDED_DROPSHIP_COVER_HEIGHT = 10;

/**
 * Parse terrain features from a hex's terrain string.
 * Handles both simple terrain type strings and JSON-encoded feature arrays.
 */
export function parseTerrainFeatures(
  terrainString: string,
): readonly ITerrainFeature[] {
  return terrainFeaturesFromString(terrainString);
}

/**
 * Get the effective height of a terrain feature for LOS blocking.
 * Buildings use encoded height metadata, others use standard losBlockHeight.
 */
export function getTerrainHeight(
  feature: ITerrainFeature,
  props: (typeof TERRAIN_PROPERTIES)[TerrainType],
): number {
  if (
    feature.type === TerrainType.Building &&
    feature.fuelTankElevation !== undefined
  ) {
    return Math.max(0, Math.trunc(feature.fuelTankElevation));
  }

  if (feature.type === TerrainType.Building && feature.level > 0) {
    return feature.level;
  }

  if (feature.type === TerrainType.Smoke) {
    return 2;
  }

  if (
    feature.type === TerrainType.HeavyIndustrial ||
    feature.type === TerrainType.PlantedField
  ) {
    return Math.max(1, Math.trunc(feature.level));
  }

  return props.losBlockHeight;
}

export function isFuelTankFeature(
  feature: Pick<ITerrainFeature, 'fuelTankId' | 'fuelTankElevation'>,
): boolean {
  return (
    feature.fuelTankElevation !== undefined || feature.fuelTankId !== undefined
  );
}

export function damageableBuildingClass(
  feature: ITerrainFeature,
  height: number,
): LOSDamageableBuildingClass | undefined {
  if (feature.constructionFactor !== undefined) {
    return feature.constructionFactor > 90 ? 'hard' : 'soft';
  }
  return height > 0 ? 'soft' : undefined;
}

function coverSideForElevation(options: {
  readonly totalElevation: number;
  readonly currentDistance: number;
  readonly targetDistance: number;
  readonly shooterHeight: number;
  readonly targetHeight: number;
}): LOSDamageableCoverSide | undefined {
  const {
    currentDistance,
    shooterHeight,
    targetDistance,
    targetHeight,
    totalElevation,
  } = options;

  if (
    targetDistance === 1 &&
    totalElevation === targetHeight &&
    shooterHeight <= targetHeight
  ) {
    return 'target';
  }
  if (
    currentDistance === 1 &&
    totalElevation === shooterHeight &&
    shooterHeight >= targetHeight
  ) {
    return 'attacker';
  }
  return undefined;
}

export function damageableCoverProviderForFeature(options: {
  readonly coord: IHexCoordinate;
  readonly feature: ITerrainFeature;
  readonly height: number;
  readonly totalElevation: number;
  readonly currentDistance: number;
  readonly targetDistance: number;
  readonly shooterHeight: number;
  readonly targetHeight: number;
}): ILOSDamageableCoverProvider | undefined {
  const { coord, feature, height, totalElevation } = options;
  if (feature.type !== TerrainType.Building || height <= 0) {
    return undefined;
  }

  const side = coverSideForElevation(options);
  if (side === undefined) {
    return undefined;
  }

  return {
    coord,
    kind: isFuelTankFeature(feature) ? 'fuel-tank' : 'building',
    side,
    terrain: TerrainType.Building,
    height,
    totalElevation,
    buildingId: feature.buildingId,
    fuelTankId: feature.fuelTankId,
    constructionFactor: feature.constructionFactor,
    buildingClass: damageableBuildingClass(feature, height),
  };
}

export function occupantStateForHex(
  occupantId: string | null,
  occupants: ILOSCalculationOptions['occupants'],
): ILOSUnitOccupantState | undefined {
  if (!occupantId || occupants === undefined) {
    return undefined;
  }

  const mapLike = occupants as ReadonlyMap<string, ILOSUnitOccupantState>;
  if (typeof mapLike.get === 'function') {
    return mapLike.get(occupantId);
  }
  return (occupants as Readonly<Record<string, ILOSUnitOccupantState>>)[
    occupantId
  ];
}

export function damageableCoverProviderForGroundedDropShip(options: {
  readonly coord: IHexCoordinate;
  readonly occupantId: string;
  readonly occupant: ILOSUnitOccupantState;
  readonly totalElevation: number;
  readonly currentDistance: number;
  readonly targetDistance: number;
  readonly shooterHeight: number;
  readonly targetHeight: number;
}): ILOSDamageableCoverProvider | undefined {
  const { coord, occupant, occupantId, totalElevation } = options;
  if (!isDropShipUnit(occupant) || !isGroundedUnit(occupant)) {
    return undefined;
  }

  const side = coverSideForElevation(options);
  if (side === undefined) {
    return undefined;
  }

  return {
    coord,
    kind: 'grounded-dropship',
    side,
    height: GROUNDED_DROPSHIP_COVER_HEIGHT,
    totalElevation,
    unitId: occupant.id ?? occupantId,
    unitType: occupant.unitType,
  };
}

interface IDropShipHex {
  readonly hex: IHexCoordinate;
  readonly hexData: Pick<IHex, 'occupantId'>;
  readonly entities: ILOSCalculationOptions;
}

export interface ICoveringDropShip {
  readonly unitId: string;
  readonly occupant: ILOSUnitOccupantState;
}

function occupantIdsForHex(context: IDropShipHex): readonly string[] {
  const byHex = context.entities.occupantIdsByHex;
  if (byHex !== undefined) {
    return byHex.get(coordToKey(context.hex)) ?? [];
  }
  const occupantId = context.hexData.occupantId;
  return occupantId ? [occupantId] : [];
}

/**
 * Tallest building or fuel tank top above the hex level, ignoring the
 * building both endpoints stand in (`LosEffects.java:1526-1534`).
 */
export function maximumBuildingHeight(
  features: readonly ITerrainFeature[],
  sameBuildingContext?: ISameBuildingContext,
): number {
  let height = 0;
  for (const feature of features) {
    if (feature.type !== TerrainType.Building) continue;
    if (sameBuildingHexCount(feature, sameBuildingContext) > 0) {
      continue;
    }
    height = Math.max(
      height,
      getTerrainHeight(feature, TERRAIN_PROPERTIES[TerrainType.Building]),
    );
  }
  return height;
}

/**
 * A grounded DropShip that is neither endpoint counts as a height-10
 * structure unless a building or fuel tank of height 10 or more already
 * fills the hex (`LosEffects.java:1536-1548`).
 */
export function coveringDropShip(
  context: IDropShipHex,
  buildingHeight: number,
): ICoveringDropShip | undefined {
  if (buildingHeight >= GROUNDED_DROPSHIP_COVER_HEIGHT) return undefined;
  const { attackerId, occupants, targetId } = context.entities;
  for (const unitId of occupantIdsForHex(context)) {
    if (unitId === attackerId || unitId === targetId) continue;
    const occupant = occupantStateForHex(unitId, occupants);
    if (
      occupant !== undefined &&
      isDropShipUnit(occupant) &&
      isGroundedUnit(occupant)
    ) {
      return { unitId, occupant };
    }
  }
  return undefined;
}

export function interveningLosDensity(feature: ITerrainFeature): number {
  switch (feature.type) {
    case TerrainType.LightWoods:
      return 1;
    case TerrainType.HeavyWoods:
      return 2;
    case TerrainType.HeavyIndustrial:
    case TerrainType.PlantedField:
      return 1;
    case TerrainType.Smoke:
      return feature.level >= 2 ? 2 : 1;
    default:
      return 0;
  }
}

/**
 * Highest intervening total per density family that leaves the line open;
 * one more blocks it.
 */
export const LOS_DENSITY_LIMITS: Readonly<Record<LOSDensityFamily, number>> = {
  'woods-smoke': 2,
  'heavy-industrial': 2,
  'planted-field': 5,
};

export function losDensityFamily(feature: ITerrainFeature): LOSDensityFamily {
  if (feature.type === TerrainType.HeavyIndustrial) {
    return 'heavy-industrial';
  }
  if (feature.type === TerrainType.PlantedField) {
    return 'planted-field';
  }
  return 'woods-smoke';
}

export function terrainFeatureAffectsLOS(options: {
  readonly feature: ITerrainFeature;
  readonly hexElevation: number;
  readonly losHeight: number;
  readonly shooterHeight: number;
  readonly targetHeight: number;
  readonly currentDistance: number;
  readonly targetDistance: number;
  readonly tacOpsLosDiagram: boolean;
}): boolean {
  const {
    currentDistance,
    feature,
    hexElevation,
    losHeight,
    shooterHeight,
    tacOpsLosDiagram,
    targetDistance,
    targetHeight,
  } = options;
  const props = TERRAIN_PROPERTIES[feature.type];
  if (!props) return false;

  const terrainHeight = hexElevation + getTerrainHeight(feature, props);
  if (tacOpsLosDiagram) {
    return terrainHeight >= losHeight;
  }

  return terrainBlocksNonDiagramLOS({
    terrainHeight,
    currentDistance,
    shooterHeight,
    targetDistance,
    targetHeight,
  });
}

function buildingFeatureForTerrain(
  terrainString: string | undefined,
): ITerrainFeature | undefined {
  return parseTerrainFeatures(terrainString ?? TerrainType.Clear).find(
    (feature) => feature.type === TerrainType.Building,
  );
}

export function sharedEndpointBuildingContext(options: {
  readonly fromHexTerrain: string | undefined;
  readonly fromBaseElevation: number;
  readonly fromLosElevation: number | undefined;
  readonly toHexTerrain: string | undefined;
  readonly toBaseElevation: number;
  readonly toLosElevation: number | undefined;
}): ISameBuildingContext | undefined {
  const {
    fromBaseElevation,
    fromHexTerrain,
    fromLosElevation,
    toBaseElevation,
    toHexTerrain,
    toLosElevation,
  } = options;
  const fromBuildingId = buildingFeatureForTerrain(fromHexTerrain)?.buildingId;
  const toBuildingId = buildingFeatureForTerrain(toHexTerrain)?.buildingId;
  const fromBuildingLevel = fromLosElevation ?? fromBaseElevation + 1;
  const toBuildingLevel = toLosElevation ?? toBaseElevation + 1;

  return fromBuildingId && fromBuildingId === toBuildingId
    ? {
        buildingId: fromBuildingId,
        endpointElevationDifference: Math.abs(
          fromBuildingLevel - toBuildingLevel,
        ),
      }
    : undefined;
}

export function sameBuildingHexCount(
  feature: ITerrainFeature,
  sameBuildingContext: ISameBuildingContext | undefined,
): number {
  if (
    feature.type !== TerrainType.Building ||
    feature.buildingId === undefined ||
    feature.buildingId !== sameBuildingContext?.buildingId
  ) {
    return 0;
  }

  return 1;
}

export function getBlockingTerrain(
  hex: IHexCoordinate,
  grid: IHexGrid,
): TerrainType | undefined {
  const hexData = grid.hexes.get(coordToKey(hex));
  if (!hexData) {
    return undefined;
  }

  for (const feature of parseTerrainFeatures(hexData.terrain)) {
    const props = TERRAIN_PROPERTIES[feature.type];
    if (interveningLosDensity(feature) > 0) {
      continue;
    }
    if (props?.blocksLOS) {
      return feature.type;
    }
  }

  return undefined;
}
