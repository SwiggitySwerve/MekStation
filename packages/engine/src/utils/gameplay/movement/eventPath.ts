import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  MovementAnimationMode,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { hexDistance, hexEquals, hexLine } from '@/utils/gameplay/hexMath';

import type { IGroundTurnRules } from './groundTurnRules';

import { oppositeFacing } from './backwardMove';
import {
  getSprintMPForCapability,
  getUnboostedRunMP,
  type IMovementCostContext,
} from './calculations';
import {
  facingForHexTransition,
  groundTurnMpCost,
  shortestRotation,
  turnRunMpCost,
  turnsFreeIntoOnlyHex,
} from './groundTurnPricing';
import { movementModeForPath } from './mode';
import { findPath } from './pathfinding';

export { groundTurnMpCost };

export {
  assertMovementStepConservation,
  decomposeMovementSteps,
} from './eventPathDecomposition';
export type { IMovementDecomposition } from './eventPathDecomposition';

export function movementAnimationModeForType(
  movementType: MovementType,
): MovementAnimationMode | null {
  switch (movementType) {
    case MovementType.Walk:
    case MovementType.Run:
    case MovementType.Jump:
      return movementType;
    case MovementType.Evade:
    case MovementType.Sprint:
      return MovementType.Run;
    default:
      return null;
  }
}

export function normalizeMovementEventPath(
  from: IHexCoordinate,
  to: IHexCoordinate,
  path?: readonly IHexCoordinate[],
): readonly IHexCoordinate[] {
  if (path && path.length > 0) {
    return path.map(copyHex);
  }

  return hexLine(from, to).map(copyHex);
}

export function buildMovementEventPath(params: {
  readonly grid: IHexGrid;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly movementType: MovementType;
  readonly capability?: IMovementCapability;
  readonly maxCost?: number;
  readonly movementContext?: IMovementCostContext;
}): readonly IHexCoordinate[] {
  const { grid, from, to, movementType, capability, maxCost, movementContext } =
    params;

  if (hexEquals(from, to)) {
    return [copyHex(from)];
  }

  if (
    movementType === MovementType.Jump ||
    movementType === MovementType.Stationary
  ) {
    return [copyHex(from), copyHex(to)];
  }

  const path = findPath({
    grid,
    start: from,
    end: to,
    maxCost: maxCost ?? Infinity,
    movementType: movementModeForPath(movementType, capability),
    context: movementContext,
  });
  return normalizeMovementEventPath(from, to, path ?? undefined);
}

export function maxMovementCostForCapability(
  capability: IMovementCapability | null | undefined,
  movementType: MovementType,
): number {
  if (!capability) {
    return Infinity;
  }

  switch (movementType) {
    case MovementType.Walk:
      return capability.walkMP;
    case MovementType.Run:
      return capability.runMP;
    case MovementType.Evade:
      return getUnboostedRunMP(capability);
    case MovementType.Sprint:
      return getSprintMPForCapability(capability);
    case MovementType.Jump:
      return capability.jumpMP;
    default:
      return 0;
  }
}

function copyHex(coord: IHexCoordinate): IHexCoordinate {
  return { q: coord.q, r: coord.r };
}

export function facingForPathEnd(
  path: readonly IHexCoordinate[],
  fallback: Facing,
): Facing {
  const previous = path[path.length - 2];
  const end = path[path.length - 1];
  if (!previous || !end) return fallback;
  return facingForHexTransition(previous, end) ?? fallback;
}

/**
 * Turning MP for a ground path: 1 MP per hexside turned, at every direction
 * change and to `toFacing` at the end (MegaMek `TurnStep.java:76-79`).
 * `startsAfterStanding`: the unit stood up (GET_UP / CAREFUL_STAND) at the
 * start of this movement, so turns before its first hex are free
 * (`TurnStep.java:78` `isHasJustStood`, cleared by the first moving step,
 * `MoveStep.java:575`).
 * `turnRules`: the unit-type rules (`groundTurnRulesForUnit`); callers that
 * omit them charge every hexside.
 */
export function calculateGroundPathTurningMpCost(params: {
  readonly path: readonly IHexCoordinate[];
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  readonly startsAfterStanding?: boolean;
  readonly turnRules?: IGroundTurnRules;
  readonly backwardHexes?: readonly number[];
}): number {
  return prepareGroundPathTurningMpCost(params)(params.toFacing);
}

/**
 * `calculateGroundPathTurningMpCost` for one path and any number of final
 * facings: the path is walked once.
 */
export function prepareGroundPathTurningMpCost(params: {
  readonly path: readonly IHexCoordinate[];
  readonly fromFacing: Facing;
  readonly startsAfterStanding?: boolean;
  readonly turnRules?: IGroundTurnRules;
  /** Path indexes entered facing away from the direction of travel. */
  readonly backwardHexes?: readonly number[];
}): (toFacing: Facing) => number {
  const { path, fromFacing, turnRules } = params;
  const start = path[0];
  if (!start) return () => 0;

  let currentFacing: Facing = fromFacing;
  let currentCoord: IHexCoordinate = start;
  let turningMpCost = 0;
  let turnsAreFree = params.startsAfterStanding === true;

  const backwardHexes = new Set(params.backwardHexes);
  for (const [offset, next] of path.slice(1).entries()) {
    if (hexEquals(currentCoord, next)) continue;

    const travel = facingForHexTransition(currentCoord, next);
    const requiredFacing =
      travel !== null && backwardHexes.has(offset + 1)
        ? oppositeFacing(travel)
        : travel;
    if (requiredFacing !== null) {
      const intoOnlyHex =
        path.length === 2 &&
        turnsFreeIntoOnlyHex(currentFacing, requiredFacing, turnRules);
      if (!turnsAreFree && !intoOnlyHex) {
        turningMpCost += turnRunMpCost(
          shortestRotation(currentFacing, requiredFacing),
          turnRules,
        );
      }
      currentFacing = requiredFacing;
    }

    turnsAreFree = false;
    currentCoord = next;
  }

  if (turnsAreFree) return () => turningMpCost;
  return (toFacing) =>
    turningMpCost +
    turnRunMpCost(shortestRotation(currentFacing, toFacing), turnRules);
}

/**
 * The MP a final facing adds to a ground path: what the owner charges to end
 * at `toFacing` minus what it charges to end at the path's own end facing, so
 * a composer pricing a picked facing adds exactly what Lock In will charge.
 */
export function calculateFinalFacingTurningMpCost(params: {
  readonly path: readonly IHexCoordinate[];
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  readonly startsAfterStanding?: boolean;
  readonly turnRules?: IGroundTurnRules;
}): number {
  const { path, fromFacing, toFacing, startsAfterStanding, turnRules } = params;
  return (
    calculateGroundPathTurningMpCost({
      path,
      fromFacing,
      toFacing,
      startsAfterStanding,
      turnRules,
    }) -
    calculateGroundPathTurningMpCost({
      path,
      fromFacing,
      toFacing: facingForPathEnd(path, fromFacing),
      startsAfterStanding,
      turnRules,
    })
  );
}

/**
 * Hexes entered along a committed path: MegaMek's `delta_distance`, which
 * grows by 1 per hex entered (`MoveStep.java:580`), jumps included
 * (`ForwardStep` compiles while jumping), and never for a turn
 * (`TurnStep.java:76-80`). TMM, charge damage and the WiGE landing check
 * read it (`Compute.java:3056-3060`, `ChargeAttackAction.java:520`,
 * `MovePathHandler.java:1932`).
 */
export function hexesEnteredAlongPath(path: readonly IHexCoordinate[]): number {
  let hexes = 0;
  let previous: IHexCoordinate | undefined;
  for (const hex of path) {
    if (previous) hexes += hexDistance(previous, hex);
    previous = hex;
  }
  return hexes;
}
