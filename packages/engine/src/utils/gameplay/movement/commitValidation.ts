import type {
  Facing,
  IHexCoordinate,
  IEnvironmentalConditions,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
  StandUpMode,
} from '@/types/gameplay';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { MovementType } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { hexEquals } from '../hexMath';
import { isCarefulStand } from '../standUpRules';
import {
  BACKWARD_LEVEL_BLOCKED,
  backwardCapability,
  backwardMover,
  mayMoveBackward,
  oppositeFacing,
} from './backwardMove';
import {
  buildCommittedMovementContext,
  committedMovementPlanReservedCost,
  validateCommitReadiness,
  type ICommittedMovementContext,
} from './commitValidationContext';
import {
  directTerrainBlockedStep,
  validateSuppliedMovementPath,
  type ISuppliedMovementPathValidation,
} from './commitValidationPath';
import { pendingConversionMovementCost } from './conversionAccounting';
import {
  movementCostContextForCapability,
  pilotMovementFacts,
} from './costContext';
import { buildMovementEventPath } from './eventPath';
import { groundTurnRulesForUnit } from './groundTurnRules';
import {
  getHullDownEntryCost,
  hullDownSupportDestroyedReason,
  getGoProneMpCost,
} from './hullDownExit';
import { clearingJamMoveRefusal } from './jamClearingMove';
import {
  lateralShiftUnitContextForUnit,
  resolveSingleForwardLateralShiftSurcharge,
} from './lateralShift';
import { moveGears } from './mixedMove';
import { validateMixedMovement } from './mixedMoveValidation';
import { movementModeForPath } from './mode';
import { calculateMovementHeat } from './modifiers';
import {
  goProneRefusal,
  moverBeforeProne,
  postureMoveRefusal,
} from './postureMove';
import { validateProneTurn } from './proneTurn';
import { projectMovementRangeHexForDestination } from './reachableDestination';
import {
  destroyedGyroBlockedReason,
  resolveRuntimeMovementCapability,
} from './runtimeCapability';
import { sprintBlockedReason } from './sprint';
import { jumpPostureBlockedReason } from './standaloneStandUp';
import { planMovement, type IPlannedMovement } from './validation';

export interface ICommittedMovementValidationInput {
  readonly grid: IHexGrid;
  readonly unit: IUnitGameState;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly capability?: IMovementCapability | null;
  readonly path?: readonly IHexCoordinate[];
  /** The unit walks backwards; a turn in its own hex is never backwards. */
  readonly backward?: boolean;
  /** Path indexes entered backwards, for a move that mixes the two. */
  readonly backwardHexes?: readonly number[];
  readonly standUpMode?: StandUpMode;
  /** A prone unit turns in its hex and does not get up (`proneTurn.ts`). */
  readonly stayProne?: boolean;
  /** The 'Mech goes hull down where the move ends. */
  readonly hullDownEntryAttempt?: boolean;
  /** The hull-down 'Mech goes prone. */
  readonly goProneAttempt?: boolean;
  /**
   * True when the unit already completed a standalone successful stand-up
   * (`UnitStood`) in the current Movement phase and has not yet consumed it.
   */
  readonly hasJustStood?: boolean;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[] | undefined;
}

export type CommittedMovementValidationResult =
  | {
      readonly valid: true;
      readonly mpCost: number;
      readonly heatGenerated: number;
      readonly path: readonly IHexCoordinate[];
      /**
       * Present when `validateMovement` refuses a destination the projection
       * accepts. The commit stays projection-authoritative; this diagnostic
       * keeps that split visible.
       */
      readonly validatorDisagreement?: string;
      /** How the accepted move is to be recorded (see `mixedMove.ts`). */
      readonly backward?: true;
      readonly backwardHexes?: readonly number[];
    }
  | {
      readonly valid: false;
      readonly reason: IMovementInvalidPayload['reason'];
      readonly details: string;
      readonly mpCost?: number;
      readonly heatGenerated?: number;
    };

/**
 * Validate a movement declaration at commit time and return the host-
 * authoritative MP, heat, and event path. Callers should pass a grid whose
 * occupant ids already reflect live unit state. A move that goes somewhere or
 * turns before going hull down also pays for the hull down.
 */
export function validateCommittedMovement(
  input: ICommittedMovementValidationInput,
): CommittedMovementValidationResult {
  return onDestroyedGyro(input, validatePostureMove(input));
}

/**
 * On a destroyed gyro a standing 'Mech without tracks takes no step that costs
 * MP, a turn or a drop in its hex included (MoveStep.java:2638-2664). A turn in
 * a jump costs none (TurnStep.java:77).
 */
function onDestroyedGyro(
  input: ICommittedMovementValidationInput,
  move: CommittedMovementValidationResult,
): CommittedMovementValidationResult {
  const { unit } = input;
  const turnsInJump =
    input.movementType === MovementType.Jump &&
    hexEquals(unit.position, input.to);
  if (!move.valid || turnsInJump) return move;
  // A conversion is its own step, which a QuadVee may still take.
  if (move.mpCost <= pendingConversionMovementCost(unit).mpCost) return move;
  const capability = buildCommittedMovementContext(input)?.movementCapability;
  const details = destroyedGyroBlockedReason(
    unit,
    movementModeForPath(input.movementType, capability),
    input.optionalRules,
  );
  if (!details) return move;
  const hullDownInPlace =
    input.hullDownEntryAttempt === true &&
    input.facing === unit.facing &&
    hexEquals(unit.position, input.to);
  return {
    valid: false,
    reason: 'InvalidDestination',
    details: hullDownInPlace
      ? 'Cannot enter hull-down with a destroyed gyro'
      : details,
    mpCost: move.mpCost,
    heatGenerated: 0,
  };
}

/** The move with the drop or hull down that ends it, and its heat. */
function validatePostureMove(
  input: ICommittedMovementValidationInput,
): CommittedMovementValidationResult {
  const inHex = hexEquals(input.unit.position, input.to);
  const staysPut = inHex && input.facing === input.unit.facing;
  if (input.hullDownEntryAttempt && staysPut && pricedAlone(input)) {
    return validateHullDownInPlace(input);
  }
  const move = validateMove({
    ...input,
    unit: moverBeforeProne(input.unit, input.goProneAttempt && inHex),
  });
  if (input.goProneAttempt && move.valid) {
    return withGoProneAfterMove(input, move);
  }
  if (!input.hullDownEntryAttempt || staysPut || !move.valid) {
    return atCarefulStandHeat(input, move);
  }
  return withHullDownAfterMove(input, move);
}

/**
 * After a careful stand the whole move counts as one, so it takes a walk's heat
 * even when it also evades (MoveStep.java:3188-3189, HeatResolver.java:91-94).
 */
function atCarefulStandHeat(
  input: ICommittedMovementValidationInput,
  move: CommittedMovementValidationResult,
): CommittedMovementValidationResult {
  if (!move.valid || input.stayProne) return move;
  if (!(input.unit.prone || input.unit.hullDown)) return move;
  const capability = buildCommittedMovementContext(input)?.movementCapability;
  if (!capability || !isCarefulStand(capability, input.standUpMode ?? 'normal'))
    return move;
  return {
    ...move,
    heatGenerated: calculateMovementHeat(MovementType.Walk, 0, capability),
  };
}

/**
 * Whether a hull down ordered where the unit is adds its own MP here: a prone
 * 'Mech's always, a standing one's when it walks, runs or evades.
 */
function pricedAlone({
  unit,
  movementType,
}: ICommittedMovementValidationInput): boolean {
  if (unit.hullDown) return false;
  return (
    unit.prone === true ||
    movementType === MovementType.Walk ||
    movementType === MovementType.Run ||
    movementType === MovementType.Evade
  );
}

/**
 * A 'Mech that goes hull down where it is pays for it on top of the MP the turn
 * used. A prone one does not stand first (HullDownStep.java:62-92).
 */
function validateHullDownInPlace(
  input: ICommittedMovementValidationInput,
): CommittedMovementValidationResult {
  const move = validateMove({
    ...input,
    stayProne: undefined,
    unit: { ...input.unit, prone: false },
  });
  const context = move.valid ? buildCommittedMovementContext(input) : null;
  if (!move.valid || !context) return move;
  const mpCost =
    move.mpCost + getHullDownEntryCost(input.unit, context.movementCapability);
  const lost = hullDownSupportDestroyedReason(
    input.unit,
    context.movementCapability,
  );
  if (lost) {
    return {
      valid: false,
      reason: 'InvalidDestination',
      details: lost,
      mpCost,
      heatGenerated: 0,
    };
  }
  // The move's cost already holds the MP used before a fall or a mine.
  if (mpCost > context.maxCost) {
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Going hull down costs ${mpCost} MP`,
      mpCost,
      heatGenerated: move.heatGenerated,
    };
  }
  return { ...move, mpCost };
}

/**
 * A move that ends prone: from its feet the drop costs 1 MP of the move's
 * gait (GoProneStep.java:55-59).
 */
function withGoProneAfterMove(
  input: ICommittedMovementValidationInput,
  move: CommittedMovementValidationResult & { readonly valid: true },
): CommittedMovementValidationResult {
  const context = buildCommittedMovementContext(input);
  const details = context
    ? goProneRefusal({
        unit: input.unit,
        capability: context.movementCapability,
        movementType: input.movementType,
        turns: input.facing !== input.unit.facing,
      })
    : 'No movement capability';
  if (!context || details !== null) {
    return {
      valid: false,
      reason: 'InvalidDestination',
      details: details ?? 'No movement capability',
      mpCost: 0,
      heatGenerated: 0,
    };
  }
  const mpCost = move.mpCost + getGoProneMpCost(input.unit);
  // The move's cost already holds the MP used before a fall or a mine.
  if (mpCost > context.maxCost) {
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Moving and going prone costs ${mpCost} MP`,
      mpCost,
      heatGenerated: move.heatGenerated,
    };
  }
  return { ...move, mpCost };
}

/**
 * MegaMek 48fcb2f64: a 'Mech that has moved on its feet pays 2 MP to go hull
 * down (HullDownStep.java:94), and a jump cannot end that way
 * (MoveStep.java:2276-2285).
 */
function withHullDownAfterMove(
  input: ICommittedMovementValidationInput,
  move: CommittedMovementValidationResult & { readonly valid: true },
): CommittedMovementValidationResult {
  const context = buildCommittedMovementContext(input);
  if (!context || input.movementType === MovementType.Jump) {
    return {
      valid: false,
      reason: 'InvalidDestination',
      details: 'A jump cannot end hull down',
    };
  }
  const mpCost =
    move.mpCost +
    getHullDownEntryCost(
      { ...input.unit, prone: false, hullDown: false },
      context.movementCapability,
    );
  // The move's cost already holds the MP used before a fall or a mine.
  if (mpCost > context.maxCost) {
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Moving and going hull down costs ${mpCost} MP`,
      mpCost,
      heatGenerated: move.heatGenerated,
    };
  }
  return { ...move, mpCost };
}

/** The move itself, without any hull down that ends it. */
function validateMove(
  input: ICommittedMovementValidationInput,
): CommittedMovementValidationResult {
  const from = input.unit.position;
  if (input.stayProne) return validateProneTurn(input);
  if (input.backwardHexes?.length) return validateGearedMovement(input);
  if (input.backward && !hexEquals(from, input.to)) {
    const capability = input.capability
      ? backwardCapability(input.capability, input.optionalRules)
      : undefined;
    const runtime = resolveRuntimeMovementCapability(input.unit, capability);
    if (
      input.movementType !== MovementType.Walk &&
      !(runtime && mayMoveBackward(runtime, input.movementType))
    ) {
      return {
        valid: false,
        reason: 'InvalidDestination',
        details: 'A unit moves backwards at walking speed only',
      };
    }
    const planned = validateMove({
      ...input,
      backward: false,
      unit: backwardMover(input.unit),
      facing: oppositeFacing(input.facing),
      capability,
    });
    return planned.valid ? { ...planned, backward: true } : planned;
  }
  const readinessFailure = validateCommitReadiness(input);
  if (readinessFailure) return readinessFailure;

  const context = buildCommittedMovementContext(input);
  if (!context) {
    return {
      valid: false,
      reason: 'NoMovementCapability',
      details: `No movement capability found for unit ${input.unit.id}`,
    };
  }

  const leavesHex = !hexEquals(from, input.to);
  const postureRefusal = postureMoveRefusal({
    standUpMode: input.unit.prone ? context.standUpMode : undefined,
    goProneAttempt: input.goProneAttempt,
    hullDownEntryAttempt: input.hullDownEntryAttempt,
    leavesHex,
    hullDown: input.unit.hullDown,
  });
  if (postureRefusal) {
    return {
      valid: false,
      reason: 'InvalidDestination',
      details: postureRefusal,
      mpCost: context.reservedCost,
      heatGenerated: 0,
    };
  }
  const clearing = clearingJamMoveRefusal(input.unit, input.movementType);
  if (clearing)
    return { valid: false, reason: 'InvalidDestination', details: clearing };
  if (input.movementType === MovementType.Sprint) {
    const details = sprintBlockedReason(
      context.movementCapability,
      input.optionalRules,
      context.stoodEarlierInPhase,
    );
    if (details) return { valid: false, reason: 'InvalidDestination', details };
  }
  const projection = projectMovementRangeHexForDestination([
    input.unit,
    input.movementType,
    input.grid,
    context.movementCapability,
    input.to,
    context.standUpMode,
    {
      environmentalConditions: input.environmentalConditions,
      optionalRules: input.optionalRules,
      hasJustStood: input.hasJustStood,
    },
  ]);
  // The range overlay omits the origin. An in-place jump still has to
  // satisfy the posture check after the lock, immobility and jet checks.
  if (
    !projection &&
    input.movementType === MovementType.Jump &&
    context.movementCapability.jumpMP > 0
  ) {
    const details = jumpPostureBlockedReason(
      input.unit,
      context.stoodEarlierInPhase,
    );
    if (details) return { valid: false, reason: 'InvalidDestination', details };
  }

  const turnRules = groundTurnRulesForUnit(
    input.unit,
    context.movementCapability,
  );
  const movementContext = committedMovementCostContext(input, context);
  const lateralShiftQualifies =
    resolveSingleForwardLateralShiftSurcharge({
      from,
      to: input.to,
      fromFacing: input.unit.facing,
      toFacing: input.facing,
      movementType: input.movementType,
      path: input.path ?? [from, input.to],
      movementCapability: context.movementCapability,
      turnRules,
      startsAfterStanding: context.startsAfterStanding,
      movementContext,
    }) !== null;
  const shouldDeferImpossibleStandUpResolution =
    input.unit.prone === true &&
    input.movementType !== MovementType.Jump &&
    projection?.standUpPsrImpossibleReason;
  const shouldDeferLateralInsufficientMp =
    projection?.movementInvalidReason === 'InsufficientMP' &&
    lateralShiftQualifies;
  if (
    projection &&
    !projection.reachable &&
    !shouldDeferImpossibleStandUpResolution &&
    !shouldDeferLateralInsufficientMp
  ) {
    return {
      valid: false,
      reason: projection.movementInvalidReason ?? 'InvalidDestination',
      details:
        projection.movementInvalidDetails ??
        projection.blockedReason ??
        'Movement is not legal',
      mpCost: projection.mpCost,
      heatGenerated: projection.heatGenerated,
    };
  }

  const validation = planMovement({
    grid: input.grid,
    position: {
      unitId: input.unit.id,
      coord: from,
      facing: input.unit.facing,
      prone: input.unit.prone ?? false,
      isStuck: input.unit.isStuck ?? false,
      ...(input.unit.canUnstickByJumping === true
        ? { canUnstickByJumping: true }
        : {}),
    },
    destination: input.to,
    newFacing: input.facing,
    movementType: input.movementType,
    capability: context.movementCapability,
    currentHeat: input.unit.heat,
    environmentalConditions: input.environmentalConditions,
    movementContext,
    turnRules,
    startsAfterStanding: context.startsAfterStanding,
    reservedCost: committedMovementPlanReservedCost(input, context),
  });

  if (!validation.valid) {
    // The projection is the canonical movement authority, so a destination it
    // accepts still commits; the validator's refusal is returned as a
    // diagnostic.
    return resolveValidatorRejection({
      input,
      from,
      context,
      projection,
      validation,
    });
  }

  return resolveValidatorAcceptedMovement({
    input,
    from,
    context,
    projection,
    validation,
    lateralShiftQualifies,
  });
}

/** A move that lists its backward entries: all of them, some, or wrong ones. */
function validateGearedMovement(
  input: ICommittedMovementValidationInput,
): CommittedMovementValidationResult {
  const { backwardHexes = [], ...rest } = input;
  const gears = moveGears(input.path ?? [], backwardHexes);
  if (input.backward || gears.kind === 'invalid') {
    return {
      valid: false,
      reason: 'InvalidPath',
      details: 'Backward steps do not match the movement path',
    };
  }
  return gears.kind === 'mixed'
    ? validateMixedMovement(rest, gears.backwardHexes)
    : validateMove({
        ...rest,
        backward: gears.kind === 'backward',
      });
}

function resolveValidatorAcceptedMovement(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
  readonly projection: ReturnType<typeof projectMovementRangeHexForDestination>;
  readonly validation: IPlannedMovement;
  readonly lateralShiftQualifies: boolean;
}): CommittedMovementValidationResult {
  const { context, from, lateralShiftQualifies, projection, validation } =
    input;
  const originalInput = input.input;
  let mpCost = validation.mpCost;
  let heatGenerated = validation.heatGenerated;
  let committedPath: readonly IHexCoordinate[] | undefined;

  if (projection?.reachable) {
    mpCost = projection.mpCost;
    heatGenerated = projection.heatGenerated ?? 0;
    committedPath = projection.path ?? [from, originalInput.to];
  }

  const resolvedPath = resolveAcceptedCommittedPath({
    input: originalInput,
    from,
    context,
    projection,
    validation,
    heatGenerated,
    lateralShiftQualifies,
  });
  if (resolvedPath.kind === 'rejected') return resolvedPath.result;
  if (resolvedPath.path !== undefined) {
    mpCost = resolvedPath.mpCost ?? mpCost;
    committedPath = resolvedPath.path;
  }

  return {
    valid: true,
    mpCost,
    heatGenerated,
    path:
      committedPath ??
      buildMovementEventPath({
        grid: originalInput.grid,
        from,
        to: originalInput.to,
        movementType: originalInput.movementType,
        capability: context.movementCapability,
        maxCost: Math.max(
          0,
          mpCost - committedMovementPlanReservedCost(originalInput, context),
        ),
        movementContext: committedMovementCostContext(originalInput, context),
      }),
  };
}

type AcceptedCommittedPathResolution =
  | {
      readonly kind: 'rejected';
      readonly result: CommittedMovementValidationResult;
    }
  | {
      readonly kind: 'accepted';
      readonly mpCost?: number;
      readonly path?: readonly IHexCoordinate[];
    };

/**
 * Validate the committed path through `validateSuppliedMovementPath`.
 * Explicit supplied paths are never substituted. For destination-only
 * declarations, `planMovement`'s declared-facing route is preferred over
 * `projection.path` when `projection.path` is rejected or strictly more
 * expensive once the declared final facing is priced; ties keep
 * `projection.path` to avoid unnecessary route drift.
 */
function resolveAcceptedCommittedPath(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
  readonly projection: ReturnType<typeof projectMovementRangeHexForDestination>;
  readonly validation: IPlannedMovement;
  readonly heatGenerated: number;
  readonly lateralShiftQualifies: boolean;
}): AcceptedCommittedPathResolution {
  const {
    from,
    input: originalInput,
    lateralShiftQualifies,
    projection,
    validation,
  } = input;
  if (originalInput.path !== undefined) {
    return validateCandidateCommittedPath({
      ...input,
      path: originalInput.path,
    });
  }

  const projectionPath = projection?.reachable ? projection.path : undefined;
  const plannedPath =
    validation.path !== undefined
      ? validation.path
      : lateralShiftQualifies &&
          projectionPath !== undefined &&
          projectionPath.length !== 2
        ? [from, originalInput.to]
        : undefined;

  if (projectionPath === undefined && plannedPath === undefined) {
    return { kind: 'accepted' };
  }
  if (
    projectionPath !== undefined &&
    (plannedPath === undefined || pathsMatch(projectionPath, plannedPath))
  ) {
    return validateCandidateCommittedPath({ ...input, path: projectionPath });
  }
  if (projectionPath === undefined) {
    return validateCandidateCommittedPath({ ...input, path: plannedPath! });
  }

  const projectionResult = validateCandidateCommittedPath({
    ...input,
    path: projectionPath,
  });
  const plannedResult = validateCandidateCommittedPath({
    ...input,
    path: plannedPath!,
  });

  if (projectionResult.kind === 'accepted') {
    return plannedResult.kind === 'accepted' &&
      (plannedResult.mpCost ?? Infinity) < (projectionResult.mpCost ?? Infinity)
      ? plannedResult
      : projectionResult;
  }
  if (plannedResult.kind === 'accepted') {
    return plannedResult;
  }
  const plannedCost = plannedResult.result.mpCost ?? Infinity;
  const projectionCost = projectionResult.result.mpCost ?? Infinity;
  return plannedCost < projectionCost ? plannedResult : projectionResult;
}

function validateCandidateCommittedPath(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly path: readonly IHexCoordinate[];
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
  readonly heatGenerated: number;
}): AcceptedCommittedPathResolution {
  const pathValidation = validateCommittedSuppliedPath({
    input: input.input,
    path: input.path,
    from: input.from,
    context: input.context,
  });
  if (!pathValidation.valid) {
    return {
      kind: 'rejected',
      result: {
        valid: false,
        reason: pathValidation.reason,
        details: pathValidation.details,
        mpCost: pathValidation.mpCost,
        heatGenerated: input.heatGenerated,
      },
    };
  }
  return {
    kind: 'accepted',
    mpCost: pathValidation.mpCost,
    path: input.path,
  };
}

function pathsMatch(
  a: readonly IHexCoordinate[],
  b: readonly IHexCoordinate[],
): boolean {
  if (a.length !== b.length) return false;
  for (const [i, hex] of a.entries()) {
    if (!hexEquals(hex, itemAt(b, i))) return false;
  }
  return true;
}

/**
 * The path a commit prices when `planMovement` rejected: the supplied path,
 * or for a destination-only declaration the projection's route, so both price
 * the entries, every turn and the turn to the declared final facing through
 * one owner (`validateSuppliedMovementPath`; MegaMek `TurnStep.java:77-79`).
 */
function committedPathToValidate(
  input: ICommittedMovementValidationInput,
  projection: ReturnType<typeof projectMovementRangeHexForDestination>,
): readonly IHexCoordinate[] | undefined {
  if (input.path !== undefined) return input.path;
  return projection?.reachable ? projection.path : undefined;
}

function committedMovementCostContext(
  input: ICommittedMovementValidationInput,
  context: ICommittedMovementContext,
) {
  return movementCostContextForCapability(
    input.movementType,
    context.movementCapability,
    {
      environmentalConditions: input.environmentalConditions,
      optionalRules: input.optionalRules,
      ...pilotMovementFacts(input.unit),
      lateralShiftUnit: lateralShiftUnitContextForUnit(
        input.unit,
        context.movementCapability,
      ),
    },
  );
}

function validateCommittedSuppliedPath(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly path: readonly IHexCoordinate[];
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
}): ISuppliedMovementPathValidation {
  const originalInput = input.input;
  return validateSuppliedMovementPath({
    grid: originalInput.grid,
    from: input.from,
    to: originalInput.to,
    path: input.path,
    fromFacing: originalInput.unit.facing,
    toFacing: originalInput.facing,
    startsAfterStanding: input.context.startsAfterStanding,
    turnRules: groundTurnRulesForUnit(
      originalInput.unit,
      input.context.movementCapability,
    ),
    movementType: originalInput.movementType,
    capability: input.context.movementCapability,
    maxCost: input.context.maxCost,
    standingCost: input.context.reservedCost,
    reservedCostLabel: input.context.reservedCostLabel,
    environmentalConditions: originalInput.environmentalConditions,
    optionalRules: originalInput.optionalRules,
    ...pilotMovementFacts(originalInput.unit),
    lateralShiftUnit: lateralShiftUnitContextForUnit(
      originalInput.unit,
      input.context.movementCapability,
    ),
  });
}

function resolveValidatorRejection(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
  readonly projection: ReturnType<typeof projectMovementRangeHexForDestination>;
  readonly validation: IPlannedMovement;
}): CommittedMovementValidationResult {
  const { context, from, projection, validation } = input;
  const originalInput = input.input;
  const validatorDisagreement = `Reachability projection accepted movement that validateMovement rejected: ${
    validation.error ?? 'unknown reason'
  }`;
  const projectionAccepted = commitProjectionAcceptedResult({
    input: originalInput,
    from,
    context,
    projection,
    validationHeat: validation.heatGenerated,
    validatorDisagreement,
  });
  if (projectionAccepted) return projectionAccepted;

  const directBlockedStep = directTerrainBlockedStep({
    grid: originalInput.grid,
    from,
    to: originalInput.to,
    movementType: originalInput.movementType,
    capability: context.movementCapability,
    standingCost: context.standingCost,
    pendingConversionCost: context.pendingConversion.mpCost,
    pendingAltitudeControlCost: context.pendingAltitudeControl.mpCost,
    environmentalConditions: originalInput.environmentalConditions,
    optionalRules: originalInput.optionalRules,
    ...pilotMovementFacts(originalInput.unit),
  });
  if (directBlockedStep) {
    return {
      valid: false,
      reason: 'TerrainBlocked',
      details: directBlockedStep.blockedReason,
      mpCost: directBlockedStep.mpCost,
      heatGenerated: validation.heatGenerated,
    };
  }

  return {
    valid: false,
    reason: movementInvalidReasonFromValidation(validation.error),
    details: validation.error ?? 'Movement is not legal',
    mpCost: validation.mpCost,
    heatGenerated: validation.heatGenerated,
  };
}

function commitProjectionAcceptedResult(input: {
  readonly input: ICommittedMovementValidationInput;
  readonly from: IHexCoordinate;
  readonly context: ICommittedMovementContext;
  readonly projection: ReturnType<typeof projectMovementRangeHexForDestination>;
  readonly validationHeat: number;
  readonly validatorDisagreement: string;
}): CommittedMovementValidationResult | null {
  const { context, from, projection } = input;
  const originalInput = input.input;
  const pathToValidate = committedPathToValidate(originalInput, projection);

  if (pathToValidate !== undefined) {
    const pathValidation = validateCommittedSuppliedPath({
      input: originalInput,
      path: pathToValidate,
      from,
      context,
    });
    if (!pathValidation.valid) {
      return {
        valid: false,
        reason: pathValidation.reason,
        details: pathValidation.details,
        mpCost: pathValidation.mpCost,
        heatGenerated: input.validationHeat,
      };
    }
    if (projection?.reachable) {
      return {
        valid: true,
        mpCost: pathValidation.mpCost ?? projection.mpCost,
        heatGenerated: projection.heatGenerated ?? 0,
        path: pathToValidate,
        validatorDisagreement: input.validatorDisagreement,
      };
    }
    return null;
  }

  if (!projection?.reachable) return null;
  return {
    valid: true,
    mpCost: projection.mpCost,
    heatGenerated: projection.heatGenerated ?? 0,
    path: projection.path ?? [from, originalInput.to],
    validatorDisagreement: input.validatorDisagreement,
  };
}

export function movementInvalidReasonFromValidation(
  error: string | undefined,
): IMovementInvalidPayload['reason'] {
  if (!error) return 'InvalidDestination';
  if (error.includes('outside map bounds')) return 'DestinationOutOfBounds';
  if (error.includes('follow-up movement')) return 'InvalidDestination';
  if (error.includes('occupied')) return 'DestinationOccupied';
  if (error.includes('cannot jump')) return 'JumpUnavailable';
  if (error.includes('max range') || error.includes('Path costs')) {
    return 'InsufficientMP';
  }
  if (error.includes('No valid')) return 'NoLegalPath';
  if (
    error.includes(BACKWARD_LEVEL_BLOCKED) ||
    error.includes('Water blocks') ||
    error.includes('requires water terrain') ||
    error.includes('requires open water terrain') ||
    error.includes('requires rail terrain') ||
    error.includes('impassable terrain') ||
    error.includes('Nightwalker prohibits running') ||
    error.includes('Elevation change') ||
    error.includes('Jump elevation rise')
  ) {
    return 'TerrainBlocked';
  }
  return 'InvalidDestination';
}
