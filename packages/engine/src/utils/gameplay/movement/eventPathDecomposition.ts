import type {
  Facing,
  IForwardStep,
  IHexCoordinate,
  IHexGrid,
  IJumpStep,
  ILateralStep,
  IMovementCapability,
  IMovementStep,
  IStandUpStep,
  ITurnStep,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { coordToKey, hexDistance, hexEquals } from '@/utils/gameplay/hexMath';

import { backwardStep, oppositeFacing } from './backwardMove';
import {
  movementCostContextForStep,
  resolveMovementCostContextForCapability,
  type IMovementCostContext,
} from './costContext';
import {
  facingForHexTransition,
  groundTurnMpCost,
  shortestRotation,
} from './groundTurnPricing';
import {
  resolveGroundTurnRules,
  type IGroundTurnRules,
} from './groundTurnRules';
import {
  calculateSingleForwardLateralShiftCost,
  maneuveringAceLateralShiftDirection,
  resolveSingleForwardLateralShiftSurcharge,
  type LateralShiftSurcharge,
} from './lateralShift';
import { movementModeForPath } from './mode';

export interface IMovementDecomposition {
  readonly steps: readonly IMovementStep[];
  readonly hexesMoved: number;
  readonly straightHexes: number;
  readonly turningMpCost: number;
  readonly netDisplacement: number;
}

export interface IDecomposeMovementInput {
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly path?: readonly IHexCoordinate[];
  /** The whole move goes backwards (see `backwardMove.ts`). */
  readonly backward?: boolean;
  readonly grid?: IHexGrid;
  readonly movementCapability?: IMovementCapability;
  readonly startedProne?: boolean;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  readonly movementContext?: IMovementCostContext;
}

interface IGroundDecompositionState {
  readonly steps: IMovementStep[];
  readonly turnRules: IGroundTurnRules | undefined;
  nextIndex: number;
  currentFacing: Facing;
  currentCoord: IHexCoordinate;
  straightHexes: number;
  turningMpCost: number;
  turnsAreFreeBeforeFirstHex: boolean;
}

/** A backward move as it is planned: forwards, with the facings reversed. */
function travelInput<
  T extends Pick<
    IDecomposeMovementInput,
    'backward' | 'fromFacing' | 'toFacing'
  >,
>(input: T): T {
  return input.backward
    ? {
        ...input,
        backward: false,
        fromFacing: oppositeFacing(input.fromFacing),
        toFacing: oppositeFacing(input.toFacing),
      }
    : input;
}

export function decomposeMovementSteps(
  input: IDecomposeMovementInput,
): IMovementDecomposition {
  if (input.backward) {
    const planned = decomposeMovementSteps(travelInput(input));
    return { ...planned, steps: planned.steps.map(backwardStep) };
  }
  const netDisplacement = hexDistance(input.from, input.to);

  if (
    input.movementType === MovementType.Stationary ||
    (hexEquals(input.from, input.to) && input.fromFacing === input.toFacing)
  ) {
    return {
      steps: [],
      hexesMoved: 0,
      straightHexes: 0,
      turningMpCost: 0,
      netDisplacement,
    };
  }

  if (hexEquals(input.from, input.to)) {
    const state = createGroundState(input);
    appendTurnSteps(state, input.toFacing);
    return {
      steps: state.steps,
      hexesMoved: 0,
      straightHexes: 0,
      turningMpCost: state.turningMpCost,
      netDisplacement,
    };
  }

  if (input.movementType === MovementType.Jump) {
    const { terrain } = lookupTerrain(input.grid, input.to);
    const jumpStep: IJumpStep = {
      kind: 'jump',
      index: 0,
      from: copyHex(input.from),
      to: copyHex(input.to),
      mpCost: input.mpUsed,
      terrainEntered: terrain,
    };
    return {
      steps: [jumpStep],
      hexesMoved: netDisplacement,
      straightHexes: 0,
      turningMpCost: 0,
      netDisplacement,
    };
  }

  return decomposeGroundMove(input, netDisplacement);
}

function decomposeGroundMove(
  input: IDecomposeMovementInput,
  netDisplacement: number,
): IMovementDecomposition {
  const path = input.path ?? [input.from, input.to];
  const state = createGroundState(input);

  if (input.startedProne) {
    const standUp: IStandUpStep = {
      kind: 'standUp',
      index: state.nextIndex++,
      at: copyHex(input.from),
      mpCost: 2,
      psrTriggered: true,
    };
    state.steps.push(standUp);
    state.turningMpCost += 2;
  }

  const lateral = tryDecomposeLateralStep(input, state);
  if (lateral) return lateral;

  for (let i = 1; i < path.length; i++) {
    appendGroundTransition(state, input, path[i]);
  }
  appendTurnSteps(state, input.toFacing);

  return {
    steps: state.steps,
    hexesMoved: Math.max(0, path.length - 1),
    straightHexes: state.straightHexes,
    turningMpCost: state.turningMpCost,
    netDisplacement,
  };
}

function createGroundState(
  input: IDecomposeMovementInput,
): IGroundDecompositionState {
  return {
    steps: [],
    turnRules: resolveGroundTurnRules(
      input.movementCapability,
      input.turnRules,
    ),
    nextIndex: 0,
    currentFacing: input.fromFacing,
    currentCoord: input.from,
    straightHexes: 0,
    turningMpCost: 0,
    turnsAreFreeBeforeFirstHex:
      input.startsAfterStanding ?? input.startedProne === true,
  };
}

/**
 * Delegates to the sole pure lateral-step eligibility and surcharge owner in
 * `lateralShift.ts` (`resolveSingleForwardLateralShiftSurcharge`).
 */
export function lateralShiftMpSurcharge(
  input: Omit<IDecomposeMovementInput, 'mpUsed' | 'grid' | 'startedProne'>,
): LateralShiftSurcharge | null {
  return resolveSingleForwardLateralShiftSurcharge(input);
}

export function canDecomposeLateralStep(
  input: Omit<IDecomposeMovementInput, 'mpUsed' | 'grid' | 'startedProne'>,
): boolean {
  return lateralShiftMpSurcharge(input) !== null;
}

/**
 * Single owner for subtracting pre-move reserves (standing / hull-down exit /
 * conversion / altitude control) from `mpUsed` before `decomposeMovementSteps`
 * compares against `lateralMovementCost`, strictly gated by
 * `canDecomposeLateralStep` so non-qualifying moves never collide with a
 * lateral price.
 */
export function resolveDecompositionMpUsedForLateralShift(
  input: Omit<IDecomposeMovementInput, 'grid' | 'startedProne'> & {
    readonly reservedCost?: number;
  },
): number {
  const reservedCost = input.reservedCost ?? 0;
  if (
    reservedCost <= 0 ||
    input.movementType === MovementType.Jump ||
    input.movementType === MovementType.Stationary
  ) {
    return input.mpUsed;
  }
  return canDecomposeLateralStep(travelInput(input))
    ? Math.max(0, input.mpUsed - reservedCost)
    : input.mpUsed;
}

function tryDecomposeLateralStep(
  input: IDecomposeMovementInput,
  state: IGroundDecompositionState,
): IMovementDecomposition | null {
  const surcharge = lateralShiftMpSurcharge({
    ...input,
    turnRules: state.turnRules,
    startsAfterStanding: state.turnsAreFreeBeforeFirstHex,
  });
  if (surcharge === null) {
    return null;
  }

  const lateralDirection = maneuveringAceLateralShiftDirection({
    from: input.from,
    to: input.to,
    facing: input.fromFacing,
  });
  const lateralCost = lateralMovementCost(input, lateralDirection, surcharge);
  if (!lateralDirection || state.turningMpCost + lateralCost !== input.mpUsed) {
    return null;
  }

  const { terrain } = lookupTerrain(input.grid, input.to);
  const lateralStep: ILateralStep = {
    kind: 'lateral',
    index: state.nextIndex++,
    direction: lateralDirection,
    from: copyHex(input.from),
    to: copyHex(input.to),
    mpCost: lateralCost,
    terrainEntered: terrain,
  };
  state.steps.push(lateralStep);
  return {
    steps: state.steps,
    hexesMoved: 1,
    straightHexes: 1,
    turningMpCost: state.turningMpCost,
    netDisplacement: hexDistance(input.from, input.to),
  };
}

function lateralMovementCost(
  input: IDecomposeMovementInput,
  lateralDirection: 'left' | 'right' | null,
  surcharge: LateralShiftSurcharge,
): number {
  if (!lateralDirection) return Infinity;
  if (!input.grid) {
    return 1 + surcharge;
  }

  const baseContext: IMovementCostContext = input.movementCapability
    ? resolveMovementCostContextForCapability(
        input.movementType,
        input.movementCapability,
        input.movementContext,
      )
    : (input.movementContext ?? {
        declaredMovementType: input.movementType,
      });
  return calculateSingleForwardLateralShiftCost(
    {
      grid: input.grid,
      from: input.from,
      to: input.to,
      movementType: movementModeForPath(
        input.movementType,
        input.movementCapability,
      ),
      movementContext: movementCostContextForStep(baseContext, true),
    },
    surcharge,
  );
}

function appendGroundTransition(
  state: IGroundDecompositionState,
  input: IDecomposeMovementInput,
  next: IHexCoordinate,
): void {
  if (hexEquals(state.currentCoord, next)) return;

  const requiredFacing = facingForHexTransition(state.currentCoord, next);
  if (requiredFacing === null) {
    appendForwardStep(
      state,
      input.grid,
      next,
      hexDistance(state.currentCoord, next),
    );
    state.turnsAreFreeBeforeFirstHex = false;
    return;
  }

  appendTurnSteps(state, requiredFacing);
  appendForwardStep(state, input.grid, next, 1);
  state.turnsAreFreeBeforeFirstHex = false;
}

function appendForwardStep(
  state: IGroundDecompositionState,
  grid: IHexGrid | undefined,
  next: IHexCoordinate,
  stepHexes: number,
): void {
  const { terrain, elevation: toElevation } = lookupTerrain(grid, next);
  const { elevation: fromElevation } = lookupTerrain(grid, state.currentCoord);
  state.steps.push({
    kind: 'forward',
    index: state.nextIndex++,
    direction: 'forward',
    from: copyHex(state.currentCoord),
    to: copyHex(next),
    mpCost: stepHexes,
    terrainEntered: terrain,
    elevationDelta: toElevation - fromElevation,
  } satisfies IForwardStep);
  state.straightHexes += stepHexes;
  state.currentCoord = next;
}

function appendTurnSteps(
  state: IGroundDecompositionState,
  targetFacing: Facing,
): void {
  let rotations = shortestRotation(state.currentFacing, targetFacing);
  if (rotations === 0) return;

  // Price the run of consecutive turns through the shared owner
  // (`groundTurnMpCost`) and preserve MegaMek's `hasJustStood` free turns
  // before the first hex entry (48fcb2f64: `TurnStep.java:76-79,90-96`,
  // `GetUpStep.java:63`, `MoveStep.java:575,1002`).
  let remainingRunCost = state.turnsAreFreeBeforeFirstHex
    ? 0
    : groundTurnMpCost(state.currentFacing, targetFacing, state.turnRules);

  while (rotations !== 0) {
    const stepDir: 1 | -1 = rotations > 0 ? 1 : -1;
    const newFacing = (((state.currentFacing + stepDir) % 6) + 6) % 6;
    const mpCost = remainingRunCost > 0 ? 1 : 0;
    remainingRunCost -= mpCost;
    const turn: ITurnStep = {
      kind: 'turn',
      index: state.nextIndex++,
      at: copyHex(state.currentCoord),
      fromFacing: state.currentFacing,
      toFacing: newFacing as Facing,
      mpCost,
    };
    state.steps.push(turn);
    state.turningMpCost += mpCost;
    state.currentFacing = newFacing as Facing;
    rotations = shortestRotation(state.currentFacing, targetFacing);
  }
}

function lookupTerrain(
  grid: IHexGrid | undefined,
  coord: IHexCoordinate,
): { terrain: string; elevation: number } {
  const hex = grid?.hexes.get(coordToKey(coord));
  return hex
    ? { terrain: hex.terrain, elevation: hex.elevation }
    : { terrain: 'unknown', elevation: 0 };
}

const copyHex = (coord: IHexCoordinate): IHexCoordinate => ({
  q: coord.q,
  r: coord.r,
});

export function assertMovementStepConservation(
  decomposition: IMovementDecomposition,
  mpUsed: number,
): void {
  const jumpMp = decomposition.steps
    .filter((s): s is IJumpStep => s.kind === 'jump')
    .reduce((acc, s) => acc + s.mpCost, 0);
  const lateralMp = decomposition.steps
    .filter((s): s is ILateralStep => s.kind === 'lateral')
    .reduce((acc, s) => acc + s.mpCost, 0);
  const lateralStepCount = decomposition.steps.filter(
    (s) => s.kind === 'lateral',
  ).length;
  const lateralSurcharge = lateralMp - lateralStepCount;
  const total =
    decomposition.straightHexes +
    decomposition.turningMpCost +
    jumpMp +
    lateralSurcharge;

  if (total !== mpUsed) {
    throw new Error(
      `[movement-step decomposition] conservation violation: ` +
        `straightHexes(${decomposition.straightHexes}) + ` +
        `turningMpCost(${decomposition.turningMpCost}) + ` +
        `jumpMp(${jumpMp}) + ` +
        `lateralSurcharge(${lateralSurcharge}) = ${total} !== mpUsed(${mpUsed})`,
    );
  }
}
