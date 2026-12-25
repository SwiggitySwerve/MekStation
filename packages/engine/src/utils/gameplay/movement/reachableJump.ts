import type {
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
  IUnitGameState,
  MovementTravelMode,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type { IMovementCostContext } from './costContext';
import type { ReservedProjectionApplier } from './reachableProjectionTypes';

import { getHex } from '../hexGrid';
import { withAutomaticWigeLandingProjection } from './automaticWigeLanding';
import {
  getJumpClearanceBlockedReason,
  getJumpElevationBlockedReason,
  getJumpElevationDelta,
} from './calculations';
import { infantryEntryBlockedReason } from './infantryTerrain';
import {
  summarizeMovementTerrain,
  type IMutableMovementTerrainSummary,
} from './movementStepCost';
import { vehicleEntryBlockedReason } from './vehicleTerrain';

interface IJumpRangeHexInput {
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly origin: IHexCoordinate;
  readonly hex: IHexCoordinate;
  readonly dist: number;
  readonly pathBudget: number;
  readonly reservedCost: number;
  readonly heatGenerated: number;
  readonly movementMode: MovementTravelMode;
  readonly costContext: IMovementCostContext;
  readonly withReservedProjection: ReservedProjectionApplier;
}

export function deriveJumpRangeHex(
  input: IJumpRangeHexInput,
): IMovementRangeHex {
  const elevationDelta = getJumpElevationDelta(
    input.grid,
    input.origin,
    input.hex,
  );
  const clearanceBlockedReason = jumpClearanceBlockedReason(input);
  if (clearanceBlockedReason) {
    return input.withReservedProjection({
      hex: input.hex,
      mpCost: input.dist + input.reservedCost,
      elevationDelta,
      elevationCost: 0,
      terrainCost: 0,
      path: [input.origin, input.hex],
      heatGenerated: 0,
      movementMode: input.movementMode,
      reachable: false,
      movementType: MovementType.Jump,
      blockedReason: clearanceBlockedReason,
      movementInvalidReason: 'TerrainBlocked',
      movementInvalidDetails: clearanceBlockedReason,
    });
  }

  return input.withReservedProjection(
    withAutomaticWigeLandingProjection(
      {
        hex: input.hex,
        mpCost: input.dist + input.reservedCost,
        elevationDelta,
        elevationCost: 0,
        terrainCost: 0,
        path: [input.origin, input.hex],
        heatGenerated: input.heatGenerated,
        movementMode: input.movementMode,
        reachable: true,
        movementType: MovementType.Jump,
      },
      input.unit,
    ),
  );
}

function jumpClearanceBlockedReason(
  input: IJumpRangeHexInput,
): string | undefined {
  return (
    getJumpElevationBlockedReason(
      input.grid,
      input.origin,
      input.hex,
      input.pathBudget,
    ) ??
    getJumpClearanceBlockedReason(
      input.grid,
      input.origin,
      input.hex,
      input.pathBudget,
    ) ??
    landingBlockedReason(input)
  );
}

/**
 * Why infantry or a vehicle may not land in the target hex
 * (ConvInfantry.java:1861-1958, MoveStep.java:3742).
 */
function landingBlockedReason(input: IJumpRangeHexInput): string | undefined {
  const target = getHex(input.grid, input.hex);
  if (!target) return undefined;
  const terrain: IMutableMovementTerrainSummary = {
    terrainFeatures: [],
    hasWaterFeature: false,
    waterLevel: 0,
    hasPavementSurfaceFeature: false,
    bridgeLevel: null,
    hasSurfaceIce: false,
    hasWoodsFeature: false,
  };
  summarizeMovementTerrain(target.terrain, terrain);
  const landing = {
    movementType: 'jump' as const,
    terrain,
    context: input.costContext,
  };
  return (
    infantryEntryBlockedReason(landing) ?? vehicleEntryBlockedReason(landing)
  );
}
