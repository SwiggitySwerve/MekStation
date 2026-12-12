import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  MovementAnimationMode,
} from '@/types/gameplay';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';
import { hexDistance, hexEquals, hexLine } from '@/utils/gameplay/hexMath';

import type { IGroundTurnRules } from './groundTurnRules';

import {
  getSprintMPForCapability,
  type IMovementCostContext,
} from './calculations';
import { findPath } from './pathfinding';

export {
  assertMovementStepConservation,
  decomposeMovementSteps,
} from './eventPathDecomposition';
export type {
  IDecomposeMovementInput,
  IMovementDecomposition,
} from './eventPathDecomposition';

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
  readonly maxCost?: number;
  readonly movementContext?: IMovementCostContext;
}): readonly IHexCoordinate[] {
  const { grid, from, to, movementType, maxCost, movementContext } = params;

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
    movementType: toUnitMovementType(movementType),
    context: movementContext,
  });
  return normalizeMovementEventPath(from, to, path ?? undefined);
}

function toUnitMovementType(
  movementType: MovementType,
): 'walk' | 'run' | 'jump' {
  switch (movementType) {
    case MovementType.Run:
    case MovementType.Evade:
    case MovementType.Sprint:
      return 'run';
    case MovementType.Jump:
      return 'jump';
    case MovementType.Walk:
    case MovementType.Stationary:
    default:
      return 'walk';
  }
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
    case MovementType.Evade:
      return capability.runMP;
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

function facingForHexTransition(
  from: IHexCoordinate,
  to: IHexCoordinate,
): Facing | null {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  for (let i = 0; i < AXIAL_DIRECTION_DELTAS.length; i++) {
    const delta = AXIAL_DIRECTION_DELTAS[i];
    if (delta.q === dq && delta.r === dr) {
      return i as Facing;
    }
  }
  return null;
}

export function facingForPathEnd(
  path: readonly IHexCoordinate[],
  fallback: Facing,
): Facing {
  if (path.length < 2) return fallback;
  return (
    facingForHexTransition(path[path.length - 2], path[path.length - 1]) ??
    fallback
  );
}

function shortestRotation(from: Facing, to: Facing): number {
  const diff = ((to - from) % 6) + 6;
  const cw = diff % 6;
  if (cw === 0) return 0;
  if (cw <= 3) return cw;
  return cw - 6;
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
}): number {
  const { path, fromFacing, toFacing, turnRules } = params;
  if (path.length === 0) return 0;

  let currentFacing: Facing = fromFacing;
  let currentCoord: IHexCoordinate = path[0];
  let turningMpCost = 0;
  let turnsAreFree = params.startsAfterStanding === true;

  for (let i = 1; i < path.length; i++) {
    const next = path[i];
    if (hexEquals(currentCoord, next)) continue;

    const requiredFacing = facingForHexTransition(currentCoord, next);
    if (requiredFacing !== null) {
      if (!turnsAreFree) {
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

  if (!turnsAreFree) {
    turningMpCost += turnRunMpCost(
      shortestRotation(currentFacing, toFacing),
      turnRules,
    );
  }
  return turningMpCost;
}

/**
 * MP to turn in place from `fromFacing` to `toFacing` before one step: the
 * turn price `calculateGroundPathTurningMpCost` charges at each direction
 * change, for searches that price turns step by step.
 */
export function groundTurnMpCost(
  fromFacing: Facing,
  toFacing: Facing,
  turnRules?: IGroundTurnRules,
): number {
  return turnRunMpCost(shortestRotation(fromFacing, toFacing), turnRules);
}

/** MP for one run of consecutive turns (`rotation` hexsides, signed). */
function turnRunMpCost(
  rotation: number,
  turnRules: IGroundTurnRules | undefined,
): number {
  const hexsides = Math.abs(rotation);
  if (turnRules?.turnsAreFree === true) return 0;
  if (turnRules?.onlyFirstOfConsecutiveTurnsCosts === true) {
    return Math.min(hexsides, 1);
  }
  return hexsides;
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
  readonly turnRules?: IGroundTurnRules;
}): number {
  const { path, fromFacing, toFacing, turnRules } = params;
  return (
    calculateGroundPathTurningMpCost({
      path,
      fromFacing,
      toFacing,
      turnRules,
    }) -
    calculateGroundPathTurningMpCost({
      path,
      fromFacing,
      toFacing: facingForPathEnd(path, fromFacing),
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
  for (let i = 1; i < path.length; i++) {
    hexes += hexDistance(path[i - 1], path[i]);
  }
  return hexes;
}
