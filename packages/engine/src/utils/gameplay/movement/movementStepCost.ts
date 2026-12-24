import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { getTerrainFeatureMovementCostModifier } from '@/utils/gameplay/terrainMovementCost';

import type { IMovementCostContext } from './costContext';
import type { UnitMovementType } from './types';

import { getHex } from '../hexGrid';
import { BACKWARD_LEVEL_BLOCKED } from './backwardMove';
import {
  hasDirectionalCliffTopTowards,
  directionalCliffBlockedReason,
  wigeSheerCliffAscentCost,
} from './cliffTerrain';
import { footing } from './fallDrop';
import {
  infantryCliffBlockedReason,
  infantryEntryBlockedReason,
  infantryFeatureCost,
} from './infantryTerrain';
import { isRunningMovementStep } from './mode';
import {
  blocksWaterMovement,
  bridgeClearanceBlockedReason,
  formatMovementModeForReason,
  isPavementSurfaceFeature,
  maxElevationChangeForMovementType,
  paysElevationCost,
  requiresOpenWaterTerrain,
  requiresRailTerrain,
  requiresWaterTerrain,
} from './terrainRules';
import { vehicleTerrainCostFactor } from './vehicleTerrain';
import { wigeBuildingClimbModeCost } from './wigeClimbModeCost';

type TerrainFeature = ReturnType<typeof terrainFeaturesFromString>[number];

interface IMovementTerrainSummary {
  readonly terrainFeatures: readonly TerrainFeature[];
  readonly hasWaterFeature: boolean;
  readonly waterLevel: number;
  readonly hasPavementSurfaceFeature: boolean;
  readonly bridgeLevel: number | null;
  readonly hasSurfaceIce: boolean;
  readonly hasWoodsFeature: boolean;
}

export interface IMutableMovementTerrainSummary {
  terrainFeatures: readonly TerrainFeature[];
  hasWaterFeature: boolean;
  waterLevel: number;
  hasPavementSurfaceFeature: boolean;
  bridgeLevel: number | null;
  hasSurfaceIce: boolean;
  hasWoodsFeature: boolean;
}

export interface IMutableMovementElevationStepCost {
  terrainCost: number;
  elevationCost: number;
  elevationDelta: number;
  blockedReason?: string;
}

interface ITerrainFeatureAccumulator {
  hasWaterFeature: boolean;
  waterLevel: number;
  hasPavementSurfaceFeature: boolean;
  bridgeLevel: number | null;
  hasIceFeature: boolean;
  hasWoodsFeature: boolean;
}

function accumulateTerrainFeature(
  feature: TerrainFeature,
  acc: ITerrainFeatureAccumulator,
): void {
  if (feature.type === TerrainType.Water) {
    acc.hasWaterFeature = true;
    acc.waterLevel = Math.max(acc.waterLevel, feature.level);
  }
  if (feature.type === TerrainType.Bridge) {
    acc.bridgeLevel = Math.max(acc.bridgeLevel ?? feature.level, feature.level);
  }
  if (feature.type === TerrainType.Ice) {
    acc.hasIceFeature = true;
  }
  if (
    feature.type === TerrainType.LightWoods ||
    feature.type === TerrainType.HeavyWoods
  ) {
    acc.hasWoodsFeature = true;
  }
  if (isPavementSurfaceFeature(feature)) {
    acc.hasPavementSurfaceFeature = true;
  }
}

export function summarizeMovementTerrain(
  terrainText: string,
  summary: IMutableMovementTerrainSummary,
): void {
  const terrainFeatures = terrainFeaturesFromString(terrainText);
  const acc: ITerrainFeatureAccumulator = {
    hasWaterFeature: false,
    waterLevel: 0,
    hasPavementSurfaceFeature: false,
    bridgeLevel: null,
    hasIceFeature: false,
    hasWoodsFeature: false,
  };

  for (const feature of terrainFeatures) {
    accumulateTerrainFeature(feature, acc);
  }

  summary.terrainFeatures = terrainFeatures;
  summary.hasWaterFeature = acc.hasWaterFeature;
  summary.waterLevel = acc.waterLevel;
  summary.hasPavementSurfaceFeature = acc.hasPavementSurfaceFeature;
  summary.bridgeLevel = acc.bridgeLevel;
  summary.hasSurfaceIce =
    acc.hasWaterFeature && acc.hasIceFeature && acc.waterLevel > 0;
  summary.hasWoodsFeature = acc.hasWoodsFeature;
}

export function movementTerrainEntryBlockedReason(input: {
  readonly movementType: UnitMovementType;
  readonly terrain: IMovementTerrainSummary;
  readonly elevation: number;
  readonly context: IMovementCostContext;
}): string | undefined {
  if (
    requiresWaterTerrain(input.movementType) &&
    !input.terrain.hasWaterFeature
  ) {
    return `${formatMovementModeForReason(input.movementType)} movement requires water terrain`;
  }
  if (
    requiresOpenWaterTerrain(input.movementType) &&
    input.terrain.hasSurfaceIce
  ) {
    return `${formatMovementModeForReason(input.movementType)} movement requires open water terrain`;
  }

  const bridgeBlocked = bridgeClearanceBlockedReason(
    input.movementType,
    input.terrain.bridgeLevel,
    input.elevation,
    input.terrain.waterLevel,
    input.context,
  );
  if (bridgeBlocked) return bridgeBlocked;

  if (
    representedLowLightMovementPenalty(input.context) > 0 &&
    hasNightwalkerMovementRelief(input.context) &&
    isBattleMechGroundMovement(input.movementType) &&
    isRunningMovementStep(
      input.movementType,
      input.context.declaredMovementType,
    )
  ) {
    return 'Terrain Master: Nightwalker prohibits running in represented low-light conditions';
  }

  if (requiresRailTerrain(input.movementType)) {
    return `${formatMovementModeForReason(input.movementType)} movement requires rail terrain`;
  }
  return infantryEntryBlockedReason(input);
}

/**
 * The extra MP per hex a unit pays to move with care in fog and darkness. A
 * jumping unit and a VTOL pay nothing (MegaMek 48fcb2f64 MoveStep.java:
 * 3307-3374). Every unit moves with care here, as MegaMek's default does.
 */
export function poorVisibilityMovementCost(
  movementType: UnitMovementType,
  context: IMovementCostContext,
): number {
  const conditions = context.environmentalConditions;
  if (!conditions || movementType === 'jump' || movementType === 'vtol') {
    return 0;
  }
  const specialty = context.environmentalSpecialty;
  const fog = FOG_MOVEMENT_PENALTIES[conditions.fog];
  // A lit way costs nothing extra under a full moon or on a moonless night;
  // pitch black still does (MoveStep.java:3330-3365).
  const lightsTheWay =
    context.searchlightOn === true && conditions.light !== 'pitch_black';
  const dark =
    hasNightwalkerMovementRelief(context) ||
    (lightsTheWay &&
      ['night', 'full_moon', 'moonless'].includes(conditions.light))
      ? 0
      : representedLowLightMovementPenalty(context);
  return (
    (specialty === 'fog' ? Math.max(0, fog - 1) : fog) +
    (specialty === 'light' ? Math.min(1, Math.max(0, dark - 1)) : dark)
  );
}

export function waterTerrainBlockedReason(input: {
  readonly movementType: UnitMovementType;
  readonly terrain: IMovementTerrainSummary;
  readonly context: IMovementCostContext;
}): string | undefined {
  if (
    input.terrain.hasWaterFeature &&
    !input.terrain.hasPavementSurfaceFeature &&
    !input.terrain.hasSurfaceIce &&
    input.terrain.waterLevel > 0 &&
    blocksWaterMovement(input.movementType, input.context) &&
    !input.context.waterCapability?.fullyAmphibious &&
    !hasFrogmanWaterMovement(input.context)
  ) {
    return 'Water blocks ground movement';
  }
  return undefined;
}

export function terrainFeatureMovementCost(input: {
  readonly terrainFeatures: readonly TerrainFeature[];
  readonly movementType: UnitMovementType;
  readonly context: IMovementCostContext;
}): number {
  return input.terrainFeatures.reduce((total, feature) => {
    if (feature.type === TerrainType.Water) return total;
    const featureCost =
      infantryFeatureCost(feature, input.movementType, input.context) ??
      getTerrainFeatureMovementCostModifier(feature, input.movementType) *
        vehicleTerrainCostFactor(feature, input.movementType, input.context);
    const relief = pilotTerrainRelief(
      feature.type,
      input.movementType,
      input.context,
    );
    return total + Math.max(0, featureCost - relief);
  }, 0);
}

/**
 * MP the pilot's abilities take off a hex's terrain cost. MegaMek
 * 48fcb2f64a1b Terrain.java:404-578 (`movementCost`); it has jungle too,
 * which this game's maps do not.
 */
function pilotTerrainRelief(
  terrain: TerrainType,
  movementType: UnitMovementType,
  context: IMovementCostContext,
): number {
  const abilities = context.pilotAbilities ?? [];
  switch (terrain) {
    case TerrainType.Rough:
    case TerrainType.Rubble:
      return (
        (hasMountaineerMovementRelief(context) ? 1 : 0) +
        footCavalryRelief(context)
      );
    case TerrainType.LightWoods:
    case TerrainType.HeavyWoods: {
      const mimics =
        context.animalMimicGait === true &&
        context.movementTerrainProfile !== 'infantry' &&
        isBattleMechGroundMovement(movementType);
      return (
        (hasSPA(abilities, 'tm_forest_ranger') ? 1 : 0) +
        (mimics ? 1 : 0) +
        footCavalryRelief(context)
      );
    }
    case TerrainType.Mud:
      return hasSPA(abilities, 'tm_swamp_beast') ? 1 : 0;
    case TerrainType.Swamp:
      // Java charges Swamp Beast infantry 1 MP, which infantry pay here anyway.
      return hasSPA(abilities, 'tm_swamp_beast') &&
        context.movementTerrainProfile !== 'infantry'
        ? 1
        : 0;
    default:
      return 0;
  }
}

/** Foot Cavalry spares leg movers 1 MP in rough, rubble and woods
 * (Terrain.java:441,464,580). */
function footCavalryRelief(context: IMovementCostContext): number {
  return context.infantryTraits?.legs === true &&
    hasSPA(context.pilotAbilities ?? [], 'foot_cav')
    ? 1
    : 0;
}

interface IMovementElevationStepCostInput {
  readonly grid: IHexGrid;
  readonly fromCoord: IHexCoordinate | undefined;
  readonly toCoord: IHexCoordinate;
  readonly toElevation: number;
  readonly terrainFeatures: readonly TerrainFeature[];
  readonly movementType: UnitMovementType;
  readonly hasPavementSurfaceFeature: boolean;
  readonly context: IMovementCostContext;
  readonly result: IMutableMovementElevationStepCost;
}

export function movementElevationStepCost(
  input: IMovementElevationStepCostInput,
): void {
  const {
    grid,
    fromCoord,
    toCoord,
    toElevation,
    terrainFeatures,
    movementType,
    hasPavementSurfaceFeature,
    context,
    result,
  } = input;

  result.terrainCost = 0;
  result.elevationCost = 0;
  result.elevationDelta = 0;
  result.blockedReason = undefined;

  if (!fromCoord) return;

  const fromHex = getHex(grid, fromCoord);
  if (!fromHex) {
    return;
  }

  const elevationDelta = toElevation - fromHex.elevation;
  result.elevationDelta = elevationDelta;
  const cliffBlockedReason = directionalCliffBlockedReason({
    movementType,
    toTerrainFeatures: terrainFeatures,
    fromCoord,
    toCoord,
    elevationDelta,
    hasPavementSurfaceFeature,
    movementModeLabel: formatMovementModeForReason(movementType),
  });
  const sheerForInfantry = infantryCliffBlockedReason({
    movementType,
    context,
    fromCoord,
    toCoord,
    fromTerrainFeatures: terrainFeaturesFromString(fromHex.terrain),
    toTerrainFeatures: terrainFeatures,
    elevationDelta,
    hasPavementSurfaceFeature,
  });
  if (cliffBlockedReason || sheerForInfantry) {
    result.blockedReason = cliffBlockedReason ?? sheerForInfantry;
    return;
  }

  if (context.backward && movementType !== 'vtol') {
    const levels = Math.abs(
      footing(grid, fromCoord, fromHex.elevation) -
        footing(grid, toCoord, toElevation),
    );
    // With the optional rule one level is allowed, never across a cliff
    // either way (MoveStep.java:4064-4081).
    const allowed =
      context.backwardLevels === true &&
      levels === 1 &&
      !hasDirectionalCliffTopTowards(terrainFeatures, toCoord, fromCoord) &&
      !hasDirectionalCliffTopTowards(
        terrainFeaturesFromString(fromHex.terrain),
        fromCoord,
        toCoord,
      );
    if (levels !== 0 && !allowed) {
      result.blockedReason = BACKWARD_LEVEL_BLOCKED;
      return;
    }
  }

  movementElevationCost(movementType, context, elevationDelta, result);
  if (result.blockedReason) return;

  result.terrainCost =
    wigeSheerCliffAscentCost({
      grid,
      fromCoord,
      toCoord,
      toTerrainFeatures: terrainFeatures,
      movementType,
      elevationDelta,
    }) +
    wigeBuildingClimbModeCost({
      grid,
      fromCoord,
      toCoord,
      toElevation,
      toTerrainFeatures: terrainFeatures,
      movementType,
    });
}

function movementElevationCost(
  movementType: UnitMovementType,
  context: IMovementCostContext,
  elevationDelta: number,
  result: IMutableMovementElevationStepCost,
): void {
  const elevationChange = Math.abs(elevationDelta);
  if (elevationChange === 0 || !paysElevationCost(movementType)) return;

  const baseElevationCost =
    elevationChange * elevationCostMultiplier(movementType, context);
  const maxElevationChange = maxElevationChangeForMovementType(
    movementType,
    context,
  );
  // Glider wings put no limit on the way down (ConvInfantry.java:2943-2948).
  const glides = elevationDelta < 0 && context.infantryTraits?.glides === true;
  if (
    !glides &&
    maxElevationChange !== null &&
    elevationChange > maxElevationChange
  ) {
    const limitLabel =
      maxElevationChange === 2
        ? 'ground movement limit'
        : `${formatMovementModeForReason(movementType)} movement limit`;
    result.elevationCost = baseElevationCost;
    result.blockedReason = `Elevation change of ${elevationChange} exceeds ${limitLabel}`;
    return;
  }

  // MoveStep.java:3572-3573: any unit that pays for levels, not only Meks.
  result.elevationCost = hasMountaineerMovementRelief(context)
    ? Math.max(0, baseElevationCost - 1)
    : baseElevationCost;
}

function elevationCostMultiplier(
  movementType: UnitMovementType,
  context: IMovementCostContext,
): number {
  if (
    context.movementTerrainProfile === 'infantry' ||
    movementType === 'tracked' ||
    movementType === 'wheeled' ||
    movementType === 'hover'
  ) {
    return 2;
  }
  return 1;
}

function hasMountaineerMovementRelief(
  context: IMovementCostContext | undefined,
): boolean {
  return hasSPA(context?.pilotAbilities ?? [], 'tm_mountaineer');
}

function hasNightwalkerMovementRelief(
  context: IMovementCostContext | undefined,
): boolean {
  return hasSPA(context?.pilotAbilities ?? [], 'tm_nightwalker');
}

function representedLowLightMovementPenalty(
  context: IMovementCostContext | undefined,
): number {
  const light = context?.environmentalConditions?.light;
  if (light === undefined) return 0;
  return REPRESENTED_LOW_LIGHT_MOVEMENT_PENALTIES[light] ?? 0;
}

function hasFrogmanWaterMovement(
  context: IMovementCostContext | undefined,
): boolean {
  return (
    context?.waterCapability?.frogmanSpecialist === true ||
    hasSPA(context?.pilotAbilities ?? [], 'tm_frogman')
  );
}

function isBattleMechGroundMovement(movementType: UnitMovementType): boolean {
  return movementType === 'walk' || movementType === 'run';
}

const FOG_MOVEMENT_PENALTIES = {
  none: 0,
  light_fog: 1,
  heavy_fog: 2,
} as const;

// Dawn counts as dusk and night as a full moon, as they do for a shot.
const REPRESENTED_LOW_LIGHT_MOVEMENT_PENALTIES = {
  daylight: 0,
  dawn: 0,
  dusk: 0,
  night: 1,
  full_moon: 1,
  glare: 1,
  moonless: 2,
  solar_flare: 2,
  pitch_black: 3,
} as const;
