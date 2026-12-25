/**
 * Movement Point Calculations
 */

import type {
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { getHex } from '../hexGrid';
import { hexLine } from '../hexMath';
import {
  movementCostContextForStep,
  type IMovementCostContext,
} from './costContext';
import {
  poorVisibilityMovementCost,
  type IMutableMovementElevationStepCost,
  type IMutableMovementTerrainSummary,
  movementElevationStepCost,
  movementTerrainEntryBlockedReason,
  summarizeMovementTerrain,
  terrainFeatureMovementCost,
  waterTerrainBlockedReason,
} from './movementStepCost';
import {
  isPavementRoadBonusEligibleMode,
  waterMovementCostModifier,
} from './terrainRules';
import { groundEntryBlockedReason } from './vehicleTerrain';

const PAVEMENT_ROAD_BONUS_MP = 1;

const movementTerrainSummary: IMutableMovementTerrainSummary = {
  terrainFeatures: [],
  hasWaterFeature: false,
  waterLevel: 0,
  hasPavementSurfaceFeature: false,
  bridgeLevel: null,
  hasSurfaceIce: false,
  hasWoodsFeature: false,
};

const movementElevationStepCostResult: IMutableMovementElevationStepCost = {
  terrainCost: 0,
  elevationCost: 0,
  elevationDelta: 0,
};

const movementTerrainEntryInput = {
  movementType: 'walk' as MovementTravelMode,
  terrain: movementTerrainSummary,
  elevation: 0,
  context: {} as IMovementCostContext,
};

const terrainFeatureMovementCostInput = {
  terrainFeatures: movementTerrainSummary.terrainFeatures,
  movementType: 'walk' as MovementTravelMode,
  context: {} as IMovementCostContext,
};

const waterTerrainBlockedInput = {
  movementType: 'walk' as MovementTravelMode,
  terrain: movementTerrainSummary,
  context: {} as IMovementCostContext,
};

export {
  applyActiveMPBoosters,
  applyJumpJetCriticalDamage,
  applyPartialWingJumpBonus,
  calculateRunMP,
  createMovementCapability,
  getEffectiveWalkMP,
  getHeatAdjustedMovementCapability,
  getMaxMP,
  getSprintMPForCapability,
  getUnboostedRunMP,
} from './movementCapability';
export {
  effectiveStepIsFirst,
  movementCostContextForCapability,
  movementCostContextForStep,
} from './costContext';
export type { IMovementCostContext } from './costContext';

interface IMovementStepCostBreakdown {
  readonly mpCost: number;
  readonly baseCost: number;
  readonly terrainCost: number;
  readonly elevationCost: number;
  readonly elevationDelta: number;
  readonly blockedReason?: string;
}

export function getPavementRoadBonusMP(
  movementMode: MovementTravelMode,
  context: Pick<
    IMovementCostContext,
    'optionalRules' | 'pavementRoadBonusProfile' | 'vehicleTerrain'
  > = {},
): number {
  return !context.vehicleTerrain?.roadBonusLost &&
    isPavementRoadBonusEligibleMode(movementMode, context)
    ? PAVEMENT_ROAD_BONUS_MP
    : 0;
}

/**
 * Get the MP cost to enter a hex based on terrain and movement type.
 * Includes terrain modifiers and elevation change costs.
 */
export function getHexMovementCost(
  grid: IHexGrid,
  coord: IHexCoordinate,
  movementType: MovementTravelMode = 'walk',
  fromCoord?: IHexCoordinate,
  context: IMovementCostContext = {},
): number {
  return getMovementStepCostBreakdown(
    grid,
    coord,
    movementType,
    fromCoord,
    context,
  ).mpCost;
}

export function getMovementStepCostBreakdown(
  grid: IHexGrid,
  coord: IHexCoordinate,
  movementType: MovementTravelMode = 'walk',
  fromCoord?: IHexCoordinate,
  context: IMovementCostContext = {},
): IMovementStepCostBreakdown {
  const hex = getHex(grid, coord);
  if (!hex) {
    return {
      mpCost: Infinity,
      baseCost: 0,
      terrainCost: 0,
      elevationCost: 0,
      elevationDelta: 0,
      blockedReason: 'Destination is outside map bounds',
    };
  }

  const baseCost = 1;
  let terrainCost = 0;

  summarizeMovementTerrain(hex.terrain, movementTerrainSummary);
  const terrain = movementTerrainSummary;
  movementTerrainEntryInput.movementType = movementType;
  movementTerrainEntryInput.elevation = hex.elevation;
  movementTerrainEntryInput.context = context;
  const entryBlockedReason = movementTerrainEntryBlockedReason(
    movementTerrainEntryInput,
  );
  if (entryBlockedReason) {
    return {
      mpCost: Infinity,
      baseCost,
      terrainCost: 0,
      elevationCost: 0,
      elevationDelta: 0,
      blockedReason: entryBlockedReason,
    };
  }

  terrainCost += poorVisibilityMovementCost(movementType, context);

  // Audit 2026-06-09 C-3/C-4: MegaMek Hex.movementCost sums Terrain.movementCost
  // over every terrain in the hex, so multi-feature hexes (e.g. rough under
  // light woods) charge each feature — not just the primary one — with
  // per-motive, per-level costs. Water is excluded because its depth-based
  // surcharge is applied separately below, and a pavement/road/bridge surface
  // bypasses the terrain sum entirely (MegaMek MoveStep: "Account for
  // terrain, unless we're moving along a road").
  if (!terrain.hasPavementSurfaceFeature) {
    terrainFeatureMovementCostInput.terrainFeatures = terrain.terrainFeatures;
    terrainFeatureMovementCostInput.movementType = movementType;
    terrainFeatureMovementCostInput.context = context;
    terrainCost += terrainFeatureMovementCost(terrainFeatureMovementCostInput);
  }

  waterTerrainBlockedInput.movementType = movementType;
  waterTerrainBlockedInput.context = context;
  // Refused here, with the terrain priced: a slide counts that price in hexes
  // no vehicle may drive into (processSkid :4778).
  const terrainBlockedReason =
    waterTerrainBlockedReason(waterTerrainBlockedInput) ??
    groundEntryBlockedReason(waterTerrainBlockedInput);
  if (terrainBlockedReason) {
    return {
      mpCost: Infinity,
      baseCost,
      terrainCost,
      elevationCost: 0,
      elevationDelta: 0,
      blockedReason: terrainBlockedReason,
    };
  }

  if (
    terrain.hasWaterFeature &&
    !terrain.hasPavementSurfaceFeature &&
    !terrain.hasSurfaceIce
  ) {
    terrainCost += waterMovementCostModifier(
      movementType,
      terrain.waterLevel,
      context,
    );
  }

  if (movementType === 'jump') {
    terrainCost = 0;
  }

  movementElevationStepCost({
    grid,
    fromCoord,
    toCoord: coord,
    toElevation: hex.elevation,
    terrainFeatures: terrain.terrainFeatures,
    movementType,
    hasPavementSurfaceFeature: terrain.hasPavementSurfaceFeature,
    context,
    result: movementElevationStepCostResult,
  });
  const elevation = movementElevationStepCostResult;
  if (elevation.blockedReason) {
    return {
      mpCost: Infinity,
      baseCost,
      terrainCost,
      elevationCost: elevation.elevationCost,
      elevationDelta: elevation.elevationDelta,
      blockedReason: elevation.blockedReason,
    };
  }
  terrainCost += elevation.terrainCost;

  const infantryWoodsDiscount =
    context.movementTerrainProfile === 'infantry' &&
    terrain.hasWoodsFeature &&
    !terrain.hasPavementSurfaceFeature
      ? 1
      : 0;
  const listedCost = Math.max(
    1,
    baseCost + terrainCost + elevation.elevationCost - infantryWoodsDiscount,
  );
  const maxMP = context.isFirstStep ? context.firstHexMaxMP : undefined;
  const capped = maxMP !== undefined && listedCost > maxMP;
  const totalCost = capped ? maxMP : listedCost;

  return {
    mpCost: totalCost,
    baseCost,
    terrainCost: capped
      ? totalCost - baseCost
      : totalCost - baseCost - elevation.elevationCost,
    elevationCost: capped ? 0 : elevation.elevationCost,
    elevationDelta: elevation.elevationDelta,
  };
}

export function getJumpElevationDelta(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
): number {
  const toHex = getHex(grid, to);
  const fromHex = getHex(grid, from);
  if (!toHex || !fromHex) return 0;
  return toHex.elevation - fromHex.elevation;
}

export function getJumpElevationBlockedReason(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
  effectiveJumpMP: number,
): string | null {
  const elevationDelta = getJumpElevationDelta(grid, from, to);
  if (elevationDelta <= effectiveJumpMP) return null;
  return `Jump elevation rise of ${elevationDelta} exceeds jump MP ${effectiveJumpMP}`;
}

function formatElevationForReason(elevation: number): string {
  return elevation >= 0 ? `+${elevation}` : `${elevation}`;
}

function representedJumpTerrainHeight(
  grid: IHexGrid,
  coord: IHexCoordinate,
): number | null {
  const hex = getHex(grid, coord);
  if (!hex) return null;

  const buildingHeight = Math.max(
    0,
    ...terrainFeaturesFromString(hex.terrain)
      .filter((feature) => feature.type === TerrainType.Building)
      .map((feature) => feature.level),
  );
  return hex.elevation + buildingHeight;
}

export function getJumpClearanceBlockedReason(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
  effectiveJumpMP: number,
): string | null {
  const fromHex = getHex(grid, from);
  if (!fromHex) return null;

  const jumpClearance = fromHex.elevation + effectiveJumpMP;
  for (const hex of hexLine(from, to).slice(1)) {
    const terrainHeight = representedJumpTerrainHeight(grid, hex);
    if (terrainHeight === null || terrainHeight <= jumpClearance) continue;
    return `Jump path height ${formatElevationForReason(terrainHeight)} at (${hex.q},${hex.r}) exceeds jump clearance ${formatElevationForReason(jumpClearance)}`;
  }
  return null;
}

interface IPathMovementCostOptions {
  /**
   * False when the path continues a move already under way, so its first step
   * is not the move's first step (MegaMek `MoveStep.evaluateFirstStep`).
   * Defaults to true.
   */
  readonly startsMove?: boolean;
}

export function calculatePathMovementCost(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementType: MovementTravelMode = 'walk',
  context: IMovementCostContext = {},
  { startsMove = true }: IPathMovementCostOptions = {},
): number {
  let total = 0;
  let prev: IHexCoordinate | undefined;
  let isFirstStep = true;
  for (const curr of path) {
    if (prev) {
      total += getHexMovementCost(
        grid,
        curr,
        movementType,
        prev,
        movementCostContextForStep(context, startsMove && isFirstStep),
      );
      isFirstStep = false;
    }
    prev = curr;
  }
  return total;
}
