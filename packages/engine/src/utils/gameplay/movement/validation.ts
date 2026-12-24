/**
 * Movement Validation
 */

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  type Facing,
  type IEnvironmentalConditions,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementValidation,
  type IUnitPosition,
  MovementType,
  type StandUpMode,
} from '@/types/gameplay';

import type { UnitMovementType } from './types';

import { isInBounds } from '../hexGrid';
import { hexDistance, hexEquals } from '../hexMath';
import {
  getHexMovementCost,
  getJumpClearanceBlockedReason,
  getJumpElevationBlockedReason,
  getMaxMP,
  getMovementStepCostBreakdown,
  movementCostContextForStep,
  type IMovementCostContext,
} from './calculations';
import { landBudgetFor } from './costContext';
import {
  calculateGroundPathTurningMpCost,
  prepareGroundPathTurningMpCost,
  groundTurnMpCost,
} from './eventPath';
import {
  resolveGroundTurnRules,
  type IGroundTurnOptions,
  type IGroundTurnRules,
} from './groundTurnRules';
import {
  calculateSingleForwardLateralShiftCost,
  resolveSingleForwardLateralShiftSurcharge,
} from './lateralShift';
import { movementModeForPath } from './mode';
import { calculateMovementHeat } from './modifiers';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import { createPathSearchSpace, findPath } from './pathfinding';
import { CANNOT_RUN_REASON } from './runtimeLegDamage';
import { isStuckMovementBlocked } from './stuckState';
import {
  findCheaperTurnAwareGroundPath,
  TurnAwareGroundSearch,
} from './turnAwareGroundSearch';

export interface IValidateMovementInput {
  readonly grid: IHexGrid;
  readonly position: IUnitPosition;
  readonly destination: IHexCoordinate;
  readonly newFacing: Facing;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly currentHeat?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly movementContext?: IMovementCostContext;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  /**
   * Explicit non-negative MP reserve charged once before movement/turning
   * costs (e.g., prone stand-up, hull-down exit, pending conversion, or
   * pending altitude control). Distinct from `startsAfterStanding`, which only
   * controls MegaMek's `hasJustStood` free initial turns and is never
   * interpreted as a price. Omit for legacy callers that price reserves
   * externally or pass already-reduced budgets.
   */
  readonly reservedCost?: number;
}

type ValidateMovementArgs =
  | readonly [input: IValidateMovementInput]
  | readonly [
      grid: IHexGrid,
      position: IUnitPosition,
      destination: IHexCoordinate,
      newFacing: Facing,
      movementType: MovementType,
      capability: IMovementCapability,
      currentHeat?: number,
      environmentalConditions?: IEnvironmentalConditions,
      movementContext?: IMovementCostContext,
    ];

/** `validateMovement`'s result plus the ground path it priced. */
export interface IPlannedMovement extends IMovementValidation {
  /**
   * The ground path whose MP `mpCost` charges; absent for a jump, a turn in
   * place, a rejected move, and a Maneuvering Ace lateral step priced below
   * the path.
   */
  readonly path?: readonly IHexCoordinate[];
}

/**
 * Validate a movement action.
 *
 * Heat reduces walking MP only; run/sprint MP are derived from the adjusted
 * walk allowance, and jump MP is heat-immune.
 */
export function validateMovement(
  ...args: ValidateMovementArgs
): IMovementValidation {
  const { path: _path, ...validation } = planMovement(...args);
  return validation;
}

/**
 * `validateMovement`, also returning the ground path it priced so a caller
 * records the route it charged for.
 */
export function planMovement(...args: ValidateMovementArgs): IPlannedMovement {
  const input = normalizeValidateMovementInput(args);
  const preconditionFailure = movementPreconditionFailure(input);
  if (preconditionFailure) return preconditionFailure;

  const distance = hexDistance(input.position.coord, input.destination);
  const movementCostContext = resolveMovementCostContext(input);
  const maxMP = getEnvironmentalMaxMP(
    input.capability,
    input.movementType,
    heatMovementPenalty(input.currentHeat),
    input.environmentalConditions,
  );
  const reservedCost = normalizeReservedCost(input.reservedCost);
  const costResolution = resolveMovementMpCost({
    ...input,
    distance,
    movementCostContext,
  });
  if (!costResolution.accepted) return costResolution.validation;

  const totalMpCost = reservedCost + costResolution.mpCost;
  if (totalMpCost > maxMP) {
    return {
      valid: false,
      error: `Destination costs ${totalMpCost} MP, but max range for ${input.movementType} is ${maxMP}`,
      mpCost: totalMpCost,
      heatGenerated: 0,
    };
  }

  const jumpBlockedReason = jumpMovementBlockedReason(
    input,
    distance,
    Math.max(0, maxMP - reservedCost),
  );
  if (jumpBlockedReason) {
    return {
      valid: false,
      error: jumpBlockedReason,
      mpCost: totalMpCost,
      heatGenerated: 0,
    };
  }

  const heatGenerated = calculateMovementHeat(input.movementType, distance, {
    movementMode: input.capability.movementMode,
    movementHeatProfile: input.capability.movementHeatProfile,
    partialWingJumpBonus: input.capability.partialWingJumpBonus,
    atmosphere: input.environmentalConditions?.atmosphere,
  });

  return {
    valid: true,
    mpCost: totalMpCost,
    heatGenerated,
    ...(costResolution.path ? { path: costResolution.path } : {}),
  };
}

function normalizeValidateMovementInput(
  args: ValidateMovementArgs,
): IValidateMovementInput {
  if (args.length === 1) return args[0];
  const [
    grid,
    position,
    destination,
    newFacing,
    movementType,
    capability,
    currentHeat = 0,
    environmentalConditions,
    movementContext,
  ] = args;
  return {
    grid,
    position,
    destination,
    newFacing,
    movementType,
    capability,
    currentHeat,
    environmentalConditions,
    movementContext,
  };
}

function movementPreconditionFailure(
  input: IValidateMovementInput,
): IMovementValidation | null {
  if (isStuckMovementBlocked(input.position, input.movementType)) {
    return invalidMovement('Unit is stuck');
  }
  // A turn made while standing up is not a move.
  if (
    input.movementType === MovementType.Run &&
    input.capability.runBarred &&
    (!hexEquals(input.position.coord, input.destination) ||
      (!input.startsAfterStanding && input.newFacing !== input.position.facing))
  ) {
    return invalidMovement(CANNOT_RUN_REASON);
  }
  if (!isInBounds(input.grid, input.destination)) {
    return invalidMovement('Destination is outside map bounds');
  }
  if (
    !hexEquals(input.position.coord, input.destination) &&
    !canEndMovementAt(
      input.grid,
      input.destination,
      input.movementType,
      input.position.unitId,
    )
  ) {
    return invalidMovement('Destination hex is occupied');
  }
  if (
    hexDistance(input.position.coord, input.destination) > 0 &&
    !canLeaveMovementHex(
      input.grid,
      input.position.coord,
      input.movementType,
      input.position.unitId,
    )
  ) {
    return invalidMovement(
      'Unit cannot make follow-up movement from a start hex occupied by another unit',
    );
  }
  if (
    input.movementType === MovementType.Jump &&
    input.capability.jumpMP === 0
  ) {
    return invalidMovement('Unit cannot jump (no jump jets)');
  }
  return null;
}

function invalidMovement(error: string): IMovementValidation {
  return {
    valid: false,
    error,
    mpCost: 0,
    heatGenerated: 0,
  };
}

function heatMovementPenalty(currentHeat: number | undefined): number {
  return currentHeat && currentHeat > 0
    ? getHeatMovementPenalty(currentHeat)
    : 0;
}

function normalizeReservedCost(reservedCost: number | undefined): number {
  if (reservedCost === undefined || !Number.isFinite(reservedCost)) {
    return 0;
  }
  return Math.max(0, reservedCost);
}

function resolveMovementCostContext(
  input: IValidateMovementInput,
): IMovementCostContext {
  const baseContext = input.movementContext;
  return {
    ...baseContext,
    ...landBudgetFor(input.movementType, input.capability),
    ...(baseContext?.declaredMovementType === undefined
      ? { declaredMovementType: input.movementType }
      : {}),
    ...(input.environmentalConditions !== undefined
      ? { environmentalConditions: input.environmentalConditions }
      : {}),
  };
}

type MovementMpCostResolution =
  | {
      readonly accepted: true;
      readonly mpCost: number;
      readonly path?: readonly IHexCoordinate[];
    }
  | { readonly accepted: false; readonly validation: IMovementValidation };

interface IMovementMpCostInput extends IValidateMovementInput {
  readonly movementCostContext?: IMovementCostContext;
  readonly distance: number;
}

function resolveMovementMpCost(
  input: IMovementMpCostInput,
): MovementMpCostResolution {
  const turnRules = resolveGroundTurnRules(input.capability, input.turnRules);
  const startsAfterStanding = input.startsAfterStanding === true;
  const turnOptions: IGroundTurnOptions | undefined =
    turnRules !== undefined || startsAfterStanding
      ? {
          ...(turnRules !== undefined ? { turnRules } : {}),
          ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
        }
      : undefined;
  const facingChangeCost = startsAfterStanding
    ? 0
    : groundTurnMpCost(input.position.facing, input.newFacing, turnRules);
  let mpCost = input.distance === 0 ? facingChangeCost : input.distance;
  if (input.movementType === MovementType.Jump || input.distance === 0) {
    return { accepted: true, mpCost };
  }

  const unitMovementType = movementModeForPath(
    input.movementType,
    input.capability,
  );
  const path = findPath({
    grid: input.grid,
    start: input.position.coord,
    end: input.destination,
    maxCost: Infinity,
    movementType: unitMovementType,
    context: input.movementCostContext,
  });
  if (!path) return groundPathFailure(input, unitMovementType);

  const pricedPath = cheapestValidatedGroundPath(
    input,
    unitMovementType,
    path,
    turnOptions,
  );
  mpCost = calculateGroundPathMpCost(
    input.grid,
    pricedPath,
    unitMovementType,
    input.position.facing,
    input.newFacing,
    input.movementCostContext,
    turnOptions,
  );
  const lateralStepCost = maneuveringAceLateralStepCost(
    input,
    unitMovementType,
  );
  return lateralStepCost !== undefined && lateralStepCost < mpCost
    ? { accepted: true, mpCost: lateralStepCost }
    : { accepted: true, mpCost, path: pricedPath };
}

/**
 * The entry-only path, unless a route costs strictly less here once turns
 * to each step and to the declared facing are priced
 * (`turnAwareGroundSearch.ts`).
 */
function cheapestValidatedGroundPath(
  input: IMovementMpCostInput,
  unitMovementType: UnitMovementType,
  path: readonly IHexCoordinate[],
  turnOptions?: IGroundTurnOptions,
): readonly IHexCoordinate[] {
  const turnRules = turnOptions?.turnRules;
  const startsAfterStanding = turnOptions?.startsAfterStanding === true;
  const price = (candidate: readonly IHexCoordinate[]): number =>
    calculateGroundPathMpCost(
      input.grid,
      candidate,
      unitMovementType,
      input.position.facing,
      input.newFacing,
      input.movementCostContext,
      turnOptions,
    );
  const currentCost = price(path);
  if (!Number.isFinite(currentCost)) return path;
  // Without free post-stand-up turns, no route turns less than the net facing
  // change and A* already found the cheapest entries, so a path turning only
  // that much is cheapest. After standing up, turns before the first step are
  // free, so a route leaving in the destination's direction can pay 0 turns.
  const turning = calculateGroundPathTurningMpCost({
    path,
    fromFacing: input.position.facing,
    toFacing: input.newFacing,
    startsAfterStanding,
    turnRules,
  });
  const minPossibleTurning = startsAfterStanding
    ? 0
    : groundTurnMpCost(input.position.facing, input.newFacing, turnRules);
  if (turning <= minPossibleTurning) {
    return path;
  }
  const search = new TurnAwareGroundSearch({
    space: createPathSearchSpace(
      input.grid,
      input.position.coord,
      unitMovementType,
      input.movementCostContext ?? {},
    ),
    fromFacing: input.position.facing,
    maxCost: currentCost,
    ...(turnRules !== undefined ? { turnRules } : {}),
    ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
  });
  return (
    findCheaperTurnAwareGroundPath({
      search,
      end: input.destination,
      toFacing: input.newFacing,
      currentCost,
      price,
    }) ?? path
  );
}

function groundPathFailure(
  input: IMovementMpCostInput,
  unitMovementType: UnitMovementType,
): MovementMpCostResolution {
  const directStep = getMovementStepCostBreakdown(
    input.grid,
    input.destination,
    unitMovementType,
    input.position.coord,
    movementCostContextForStep(
      input.movementCostContext ?? {},
      input.distance === 1,
    ),
  );
  if (!Number.isFinite(directStep.mpCost)) {
    return {
      accepted: false,
      validation: invalidMovement(
        directStep.blockedReason ??
          `Path crosses impassable terrain at (${input.destination.q}, ${input.destination.r})`,
      ),
    };
  }

  return {
    accepted: false,
    validation: invalidMovement('No valid ground path to destination'),
  };
}

function maneuveringAceLateralStepCost(
  input: IMovementMpCostInput,
  unitMovementType: UnitMovementType,
): number | undefined {
  const surcharge = resolveSingleForwardLateralShiftSurcharge({
    from: input.position.coord,
    to: input.destination,
    fromFacing: input.position.facing,
    toFacing: input.newFacing,
    movementType: input.movementType,
    movementCapability: input.capability,
    turnRules: input.turnRules,
    startsAfterStanding: input.startsAfterStanding,
    movementContext: input.movementCostContext,
  });
  if (surcharge === null) return undefined;

  return calculateSingleForwardLateralShiftCost(
    {
      grid: input.grid,
      from: input.position.coord,
      to: input.destination,
      movementType: unitMovementType,
      movementContext: movementCostContextForStep(
        input.movementCostContext ?? {},
        true,
      ),
    },
    surcharge,
  );
}

function jumpMovementBlockedReason(
  input: IValidateMovementInput,
  distance: number,
  maxMP: number,
): string | undefined {
  if (input.movementType !== MovementType.Jump || distance <= 0) {
    return undefined;
  }

  return (
    getJumpElevationBlockedReason(
      input.grid,
      input.position.coord,
      input.destination,
      maxMP,
    ) ??
    getJumpClearanceBlockedReason(
      input.grid,
      input.position.coord,
      input.destination,
      maxMP,
    ) ??
    undefined
  );
}

export function getFacingChangeCost(from: Facing, to: Facing): number {
  const diff = Math.abs(from - to);
  return Math.min(diff, 6 - diff);
}

export function getEnvironmentalMaxMP(
  capability: IMovementCapability,
  movementType: MovementType,
  heatPenalty: number,
  environmentalConditions: IEnvironmentalConditions | undefined,
): number {
  if (environmentalConditions === undefined) {
    return getMaxMP(capability, movementType, heatPenalty);
  }
  const { atmosphere, gravity } = environmentalConditions;
  if (movementType !== MovementType.Jump) {
    return getMaxMP({ ...capability, gravity }, movementType, heatPenalty);
  }

  // getMaxMP takes the lift thinner air costs a partial wing, once, whether the
  // capability already names the battle's air or not.
  return getMaxMP(
    {
      ...capability,
      gravity,
      atmosphere: atmosphere === 'standard' ? undefined : atmosphere,
    },
    movementType,
  );
}

function calculatePathMovementCost(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementType: UnitMovementType,
  movementContext?: IMovementCostContext,
): number {
  let total = 0;
  const baseContext = movementContext ?? {};

  let previous: IHexCoordinate | undefined;
  let isFirstStep = true;
  for (const hex of path) {
    if (previous) {
      const stepCost = getHexMovementCost(
        grid,
        hex,
        movementType,
        previous,
        movementCostContextForStep(baseContext, isFirstStep),
      );
      if (!Number.isFinite(stepCost)) return Infinity;
      total += stepCost;
      isFirstStep = false;
    }
    previous = hex;
  }

  return total;
}

export function calculateGroundPathMpCost(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementType: UnitMovementType,
  fromFacing: Facing,
  toFacing: Facing,
  movementContext?: IMovementCostContext,
  turnOptions?: IGroundTurnOptions,
): number {
  return prepareGroundPathMpCost(
    grid,
    path,
    movementType,
    fromFacing,
    movementContext,
    turnOptions,
  )(toFacing);
}

/**
 * Price the path's entries once, then apply each requested final facing.
 * Use only while this path, grid and movement context remain unchanged.
 * Without `searchedCost` every preparation reads fresh costs; nothing is
 * cached across calls.
 */
export function prepareGroundPathMpCost(
  grid: IHexGrid,
  path: readonly IHexCoordinate[],
  movementType: UnitMovementType,
  fromFacing: Facing,
  movementContext?: IMovementCostContext,
  turnOptions?: IGroundTurnOptions,
  /** The path's entry MP when a search over these same inputs priced it. */
  searchedCost?: number,
): (toFacing: Facing) => number {
  const pathCost =
    searchedCost ??
    calculatePathMovementCost(grid, path, movementType, movementContext);
  const turning = prepareGroundPathTurningMpCost({
    path,
    fromFacing,
    startsAfterStanding: turnOptions?.startsAfterStanding,
    turnRules: turnOptions?.turnRules,
  });
  return (toFacing) => pathCost + turning(toFacing);
}

/**
 * Check if a unit is prone and needs to stand.
 * Normal stand-up costs 2 MP. MegaMek charges 1 MP when the unit only has
 * runMP 1, matching GetUpStep's reduced-cost edge case.
 */
export function canStand(
  position: IUnitPosition,
  capability: IMovementCapability,
): boolean {
  return position.prone && capability.walkMP > 0;
}

/**
 * Get the MP cost to stand from prone.
 * TacOps careful stand uses the whole walking allowance when walk MP is
 * above 2; otherwise MegaMek falls back to the normal stand-up cost.
 */
export function getStandingCost(
  capability: IMovementCapability,
  standUpMode: StandUpMode = 'normal',
): number {
  if (standUpMode === 'careful' && capability.walkMP > 2) {
    return capability.walkMP;
  }
  return capability.runMP === 1 ? 1 : 2;
}

export interface IGetValidDestinationsInput {
  readonly grid: IHexGrid;
  readonly position: IUnitPosition;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly currentHeat?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly movementContext?: IMovementCostContext;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  readonly reservedCost?: number;
}

type GetValidDestinationsArgs =
  | readonly [input: IGetValidDestinationsInput]
  | readonly [
      grid: IHexGrid,
      position: IUnitPosition,
      movementType: MovementType,
      capability: IMovementCapability,
      currentHeat?: number,
      environmentalConditions?: IEnvironmentalConditions,
      movementContext?: IMovementCostContext,
    ];

/**
 * Get all valid destinations for a movement type.
 */
export function getValidDestinations(
  ...args: GetValidDestinationsArgs
): readonly IHexCoordinate[] {
  const input = normalizeGetValidDestinationsInput(args);
  const maxMP = getEnvironmentalMaxMP(
    input.capability,
    input.movementType,
    heatMovementPenalty(input.currentHeat),
    input.environmentalConditions,
  );
  const reservedCost = normalizeReservedCost(input.reservedCost);
  if (maxMP === 0) {
    return reservedCost > 0 ? [] : [input.position.coord];
  }

  const destinations: IHexCoordinate[] = [];

  for (let dq = -maxMP; dq <= maxMP; dq++) {
    for (let dr = -maxMP; dr <= maxMP; dr++) {
      const destination: IHexCoordinate = {
        q: input.position.coord.q + dq,
        r: input.position.coord.r + dr,
      };

      const validation = validateMovement({
        grid: input.grid,
        position: input.position,
        destination,
        newFacing: input.position.facing,
        movementType: input.movementType,
        capability: input.capability,
        currentHeat: input.currentHeat,
        environmentalConditions: input.environmentalConditions,
        movementContext: input.movementContext,
        turnRules: input.turnRules,
        startsAfterStanding: input.startsAfterStanding,
        ...(input.reservedCost !== undefined
          ? { reservedCost: input.reservedCost }
          : {}),
      });

      if (validation.valid) {
        destinations.push(destination);
      }
    }
  }

  return destinations;
}

function normalizeGetValidDestinationsInput(
  args: GetValidDestinationsArgs,
): IGetValidDestinationsInput {
  if (args.length === 1) return args[0];
  const [
    grid,
    position,
    movementType,
    capability,
    currentHeat = 0,
    environmentalConditions,
    movementContext,
  ] = args;
  return {
    grid,
    position,
    movementType,
    capability,
    currentHeat,
    environmentalConditions,
    movementContext,
  };
}
