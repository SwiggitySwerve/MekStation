import type {
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
  IUnitGameState,
  MovementTravelMode,
} from '@/types/gameplay';
import type { MovementType } from '@/types/gameplay';

import type { IGroundTurnRules } from './groundTurnRules';
import type {
  HullDownExitProjection,
  ReservedProjectionApplier,
  StandUpProjection,
} from './reachableProjectionTypes';

import { withAutomaticWigeLandingProjection } from './automaticWigeLanding';
import {
  calculatePathMovementCost,
  type IMovementCostContext,
} from './calculations';
import {
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from './eventPath';
import {
  createTurnAwareGroundSearch,
  type GroundSearchCache,
  type GroundSearchKind,
  groundSearchBounds,
} from './groundSearchCache';
import {
  createPathSearchSpace,
  findPath,
  findPathInSearchSpace,
} from './pathfinding';
import {
  allowedPathCostFor,
  blockedRangeHex,
  finalStepCost,
  overBudgetRangeHex,
} from './rangeHexProjection';
import { withPostureProjection } from './reachableProjectionHelpers';
import { findCheaperTurnAwareGroundPath } from './turnAwareGroundSearch';

export interface IGroundRangeHexInput {
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly origin: IHexCoordinate;
  readonly hex: IHexCoordinate;
  readonly mpType: MovementType;
  readonly movementMode: MovementTravelMode;
  readonly pathBudget: number;
  readonly maxPathCost: number;
  readonly reservedCost: number;
  readonly reservedNoun: string;
  readonly costContext: IMovementCostContext;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  readonly heatGenerated: number;
  readonly standUpProjection: StandUpProjection;
  readonly hullDownExitProjection: HullDownExitProjection;
  readonly withReservedProjection: ReservedProjectionApplier;
  /** Shared searches of a whole-overlay projection; absent for one destination. */
  readonly groundSearches?: GroundSearchCache;
}

export function deriveGroundRangeHex(
  input: IGroundRangeHexInput,
): IMovementRangeHex {
  const found = findReachableGroundPath(input);
  if (!found || found.path.length === 0) {
    return deriveBlockedGroundRangeHex(input);
  }

  const path = cheapestGroundPathWithTurns(input, found);
  const pathCost = calculatePathMovementCost(
    input.grid,
    path,
    input.movementMode,
    input.costContext,
  );
  const turningCost = calculateGroundProjectionTurningCost(input, path);
  const cost = pathCost + turningCost + input.reservedCost;
  // Turns can take a route over budget; off the road it gets no road bonus.
  const allowedCost = allowedPathCostFor(
    input.grid,
    path,
    input.movementMode,
    input.pathBudget,
    input.maxPathCost,
  );
  const maxTotalCost = allowedCost + input.reservedCost;
  if (cost > maxTotalCost) {
    return deriveGroundOverMaxTotalRangeHex(
      input,
      path,
      cost,
      maxTotalCost,
      turningCost,
    );
  }

  const finalStep = finalStepCost(
    input.grid,
    path,
    input.movementMode,
    input.costContext,
  );
  return input.withReservedProjection(
    withAutomaticWigeLandingProjection(
      {
        hex: input.hex,
        mpCost: cost,
        terrainCost: finalStep?.terrainCost,
        elevationDelta: finalStep?.elevationDelta,
        elevationCost: finalStep?.elevationCost,
        turningCost: turningCost > 0 ? turningCost : undefined,
        path,
        heatGenerated: input.heatGenerated,
        movementMode: input.movementMode,
        reachable: true,
        movementType: input.mpType,
        ...input.standUpProjection,
        ...input.hullDownExitProjection,
      },
      input.unit,
    ),
  );
}

interface IFoundGroundPath {
  readonly path: readonly IHexCoordinate[];
  readonly kind: GroundSearchKind;
}

function findReachableGroundPath(
  input: IGroundRangeHexInput,
): IFoundGroundPath | null {
  const directPath = searchGroundPath(input, 'budget');
  if (directPath) return { path: directPath, kind: 'budget' };
  if (input.maxPathCost <= input.pathBudget) return null;

  const roadPath = searchGroundPath(input, 'roadBonus');
  return roadPath ? { path: roadPath, kind: 'roadBonus' } : null;
}

/**
 * The entry-only search's path, unless a route within the same search's
 * bound costs strictly less once turns are priced
 * (`turnAwareGroundSearch.ts`).
 */
function cheapestGroundPathWithTurns(
  input: IGroundRangeHexInput,
  found: IFoundGroundPath,
): readonly IHexCoordinate[] {
  const price = (path: readonly IHexCoordinate[]): number =>
    calculatePathMovementCost(
      input.grid,
      path,
      input.movementMode,
      input.costContext,
    ) + calculateGroundProjectionTurningCost(input, path);
  const currentCost = price(found.path);
  if (calculateGroundProjectionTurningCost(input, found.path) === 0) {
    return found.path;
  }
  const searches = input.groundSearches?.searchesFor(input);
  const search = searches
    ? searches.turnAwareSearch(found.kind, input.unit.facing, {
        turnRules: input.turnRules,
        startsAfterStanding: input.startsAfterStanding,
      })
    : createTurnAwareGroundSearch(
        input,
        found.kind,
        createPathSearchSpace(
          input.grid,
          input.origin,
          input.movementMode,
          input.costContext,
        ),
        input.unit.facing,
      );
  return (
    findCheaperTurnAwareGroundPath({
      search,
      end: input.hex,
      currentCost,
      price,
    }) ?? found.path
  );
}

function searchGroundPath(
  input: IGroundRangeHexInput,
  kind: GroundSearchKind,
): readonly IHexCoordinate[] | null {
  const { maxCost, options } = groundSearchBounds(input, kind);
  const searches = input.groundSearches?.searchesFor(input);
  if (!searches) {
    return findPath({
      grid: input.grid,
      start: input.origin,
      end: input.hex,
      maxCost,
      movementType: input.movementMode,
      context: input.costContext,
      options,
    });
  }
  if (!searches.mayReach(kind, input.hex)) return null;
  return findPathInSearchSpace(searches.space, input.hex, maxCost, options);
}

function deriveBlockedGroundRangeHex(
  input: IGroundRangeHexInput,
): IMovementRangeHex {
  const blockedProjection = blockedRangeHex({
    grid: input.grid,
    origin: input.origin,
    hex: input.hex,
    mpType: input.mpType,
    movementMode: input.movementMode,
    maxCost: input.maxPathCost,
    blockedReason: `No legal ${input.movementMode} path within ${input.maxPathCost} MP`,
    costContext: input.costContext,
  });
  if (blockedProjection.movementInvalidReason === 'TerrainBlocked') {
    return input.withReservedProjection(
      withPostureProjection(
        blockedProjection,
        input.standUpProjection,
        input.hullDownExitProjection,
      ),
    );
  }

  const diagnosticPath = searchGroundPath(input, 'diagnostic');
  if (diagnosticPath && diagnosticPath.length > 0) {
    return deriveOverBudgetGroundRangeHex(input, diagnosticPath);
  }

  return input.withReservedProjection(
    withPostureProjection(
      blockedProjection,
      input.standUpProjection,
      input.hullDownExitProjection,
    ),
  );
}

function deriveOverBudgetGroundRangeHex(
  input: IGroundRangeHexInput,
  diagnosticPath: readonly IHexCoordinate[],
): IMovementRangeHex {
  return input.withReservedProjection(
    withPostureProjection(
      overBudgetRangeHex({
        grid: input.grid,
        path: diagnosticPath,
        hex: input.hex,
        mpType: input.mpType,
        movementMode: input.movementMode,
        pathBudget: input.pathBudget,
        maxPathCost: input.maxPathCost,
        standingCost: input.reservedCost,
        turningCost: calculateGroundProjectionTurningCost(
          input,
          diagnosticPath,
        ),
        reservedCostLabel: input.reservedNoun,
        costContext: input.costContext,
      }),
      input.standUpProjection,
      input.hullDownExitProjection,
    ),
  );
}

function deriveGroundOverMaxTotalRangeHex(
  input: IGroundRangeHexInput,
  path: readonly IHexCoordinate[],
  cost: number,
  maxTotalCost: number,
  turningCost: number,
): IMovementRangeHex {
  const finalStep = finalStepCost(
    input.grid,
    path,
    input.movementMode,
    input.costContext,
  );
  const details =
    input.reservedCost > 0
      ? `Path costs ${cost} MP${turningCostDetail(turningCost)} including ${input.reservedNoun}, but only ${maxTotalCost} MP is available`
      : `Path costs ${cost} MP${turningCostDetail(turningCost)}, but only ${maxTotalCost} MP is available`;
  return input.withReservedProjection({
    hex: input.hex,
    mpCost: cost,
    terrainCost: finalStep?.terrainCost,
    elevationDelta: finalStep?.elevationDelta,
    elevationCost: finalStep?.elevationCost,
    turningCost: turningCost > 0 ? turningCost : undefined,
    path,
    heatGenerated: 0,
    movementMode: input.movementMode,
    reachable: false,
    movementType: input.mpType,
    blockedReason: details,
    movementInvalidReason: 'InsufficientMP',
    movementInvalidDetails: details,
    ...input.standUpProjection,
    ...input.hullDownExitProjection,
  });
}

function calculateGroundProjectionTurningCost(
  input: IGroundRangeHexInput,
  path: readonly IHexCoordinate[],
): number {
  return calculateGroundPathTurningMpCost({
    path,
    fromFacing: input.unit.facing,
    toFacing: facingForPathEnd(path, input.unit.facing),
    startsAfterStanding: input.startsAfterStanding,
    turnRules: input.turnRules,
  });
}

function turningCostDetail(turningCost: number): string {
  return turningCost > 0 ? ` including turning +${turningCost}` : '';
}
