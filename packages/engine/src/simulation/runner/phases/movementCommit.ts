import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { withoutBuildings } from '@/simulation/ai/AIWalls';
import {
  type Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitPosition,
} from '@/types/gameplay';
import { minesMetOnTheWay } from '@/utils/gameplay/gameSessionMoveMines';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { groundEntries } from '@/utils/gameplay/minefields/sessionMines';
import {
  clearPendingAltitudeControlMovementCost,
  hasPendingAltitudeControlMovementCost,
} from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  backwardCapability,
  backwardMover,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';
import {
  buildCommittedMovementContext,
  committedMovementDeclaredReserveOptions,
  committedMovementPlanReservedCost,
  type ICommittedMovementContext,
} from '@/utils/gameplay/movement/commitValidationContext';
import {
  clearPendingConversionMovementCost,
  hasPendingConversionMovementCost,
} from '@/utils/gameplay/movement/conversionAccounting';
import {
  movementCostContextForCapability,
  pilotMovementFacts,
  type IMovementCostContext,
} from '@/utils/gameplay/movement/costContext';
import {
  buildMovementEventPath,
  decomposeMovementSteps,
  maxMovementCostForCapability,
  movementAnimationModeForType,
  normalizeMovementEventPath,
} from '@/utils/gameplay/movement/eventPath';
import { resolveDecompositionMpUsedForLateralShift } from '@/utils/gameplay/movement/eventPathDecomposition';
import {
  groundTurnRulesForUnit,
  type IGroundTurnRules,
} from '@/utils/gameplay/movement/groundTurnRules';
import { getHullDownExitCost } from '@/utils/gameplay/movement/hullDownExit';
import { lateralShiftUnitContextForUnit } from '@/utils/gameplay/movement/lateralShift';
import { orderOfTheTurn } from '@/utils/gameplay/movement/movingOnAfterFall';
import { jumpPostureBlockedReason } from '@/utils/gameplay/movement/standaloneStandUp';
import {
  planMovement,
  type IPlannedMovement,
} from '@/utils/gameplay/movement/validation';
import { entryAt } from '@/utils/indexed';

import type { IMovementEvent } from '../../ai/AIPlayerEvents';

import { applyMovementEvent } from '../SimulationRunnerState';
import { queueMovementDamagePSRs } from './movementDamagePsr';
import { applyRunnerExtremeGravity } from './movementExtremeGravity';
import { walkRunnerMovementChecks } from './movementMidMove';
import { applyMovementMinefieldEffects } from './movementMines';
import { endRunnerMovingOn } from './movementStandUp';
import { queueMovementTerrainPSRs } from './movementTerrainPsr';
import { createGameEvent } from './utils';

function buildRunnerMovementPosition(
  unitId: string,
  unit: Pick<
    IGameState['units'][string],
    'position' | 'facing' | 'prone' | 'isStuck' | 'canUnstickByJumping'
  >,
): IUnitPosition {
  return {
    unitId,
    coord: unit.position,
    facing: unit.facing,
    prone: unit.prone ?? false,
    isStuck: unit.isStuck ?? false,
    ...(unit.canUnstickByJumping === true ? { canUnstickByJumping: true } : {}),
  };
}

/**
 * Explicit hull-down exit predicate matching MegaMek `48fcb2f64`
 * `MoveStep.java:888-891,2441-2446,3177-3182` and `aiMovementResolution.ts`:
 * Mek-style ground moves pay `getHullDownExitCost` (`standingCost > 0`), while
 * non-Mek hull-down units (e.g. tracked vehicles) exit when displacing out of
 * the hull-down hex on non-stationary movement.
 */
function isRunnerHullDownExit(options: {
  readonly unit: Pick<IGameState['units'][string], 'position' | 'hullDown'>;
  readonly to: IHexCoordinate;
  readonly movementType: MovementType;
  readonly standingCost: number;
}): boolean {
  return (
    options.standingCost > 0 ||
    (options.unit.hullDown === true &&
      options.movementType !== MovementType.Stationary &&
      !hexEquals(options.unit.position, options.to))
  );
}

interface IRunnerLegContext {
  readonly capability: IMovementCapability;
  readonly committedContext: ICommittedMovementContext;
  readonly turnRules: IGroundTurnRules;
  readonly standingCost: number;
  readonly reservedCost: number;
  readonly startsAfterStanding: boolean;
  readonly hullDownExitAttempt: boolean;
  readonly movementContext: IMovementCostContext;
}

function resolveRunnerLegContext(options: {
  readonly unit: IGameState['units'][string];
  readonly to: IHexCoordinate;
  readonly movementType: MovementType;
  readonly validationCapability: IMovementCapability;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  readonly hullDownExitAttempt?: boolean;
  readonly movementContext?: IMovementCostContext;
}): IRunnerLegContext {
  const committedContext = buildCommittedMovementContext({
    unit: options.unit,
    capability: options.validationCapability,
    movementType: options.movementType,
    environmentalConditions: options.environmentalConditions,
  })!;
  const capability = committedContext.movementCapability;
  const hullDownExitCost = getHullDownExitCost(
    options.unit,
    capability,
    options.movementType,
  );
  const standingCost = committedContext.standingCost;
  const reservedCost = committedMovementPlanReservedCost(
    { unit: options.unit, movementType: options.movementType },
    committedContext,
  );
  const lateralShiftUnit = lateralShiftUnitContextForUnit(
    options.unit,
    capability,
  );
  const movementContext = options.movementContext
    ? options.movementContext.lateralShiftUnit !== undefined ||
      lateralShiftUnit === undefined
      ? options.movementContext
      : { ...options.movementContext, lateralShiftUnit }
    : movementCostContextForCapability(options.movementType, capability, {
        environmentalConditions: options.environmentalConditions,
        optionalRules: options.optionalRules,
        ...pilotMovementFacts(options.unit),
        lateralShiftUnit,
      });
  return {
    capability,
    committedContext,
    turnRules:
      options.turnRules ?? groundTurnRulesForUnit(options.unit, capability),
    standingCost,
    reservedCost,
    startsAfterStanding:
      options.startsAfterStanding ?? committedContext.startsAfterStanding,
    hullDownExitAttempt:
      options.hullDownExitAttempt ??
      isRunnerHullDownExit({
        unit: options.unit,
        to: options.to,
        movementType: options.movementType,
        standingCost: hullDownExitCost,
      }),
    movementContext,
  };
}

/** A leg as planned (see `backwardMove.ts` and `AIWalls.ts`). */
function plannedLeg<
  T extends {
    readonly grid: IHexGrid;
    readonly unit: IGameState['units'][string];
    readonly payload: IMovementEvent['payload'];
    readonly validationCapability: IMovementCapability;
    readonly optionalRules?: readonly string[];
  },
>(order: T): T {
  const { payload, unit, validationCapability } = order;
  const leg = payload.avoidsBuildings
    ? { ...order, grid: withoutBuildings(order.grid, unit.position) }
    : order;
  if (!payload.backward) return leg;
  const { backward: _, ...planned } = payload;
  return {
    ...leg,
    unit: backwardMover(unit),
    payload: { ...planned, facing: oppositeFacing(planned.facing as Facing) },
    validationCapability: backwardCapability(
      validationCapability,
      leg.optionalRules,
    ),
  };
}

export function planRunnerMovementLeg(options: {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IGameState['units'][string];
  readonly payload: IMovementEvent['payload'];
  readonly validationCapability: IMovementCapability;
  readonly validationHeat: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
}): IRunnerLegContext & { readonly validation: IPlannedMovement } {
  const {
    grid,
    unitId,
    unit,
    payload,
    validationCapability,
    validationHeat,
    environmentalConditions,
    optionalRules,
  } = plannedLeg(options);
  const legContext = resolveRunnerLegContext({
    unit,
    to: payload.to,
    movementType: payload.movementType,
    validationCapability,
    environmentalConditions,
    optionalRules,
  });
  const blocked =
    payload.movementType === MovementType.Jump &&
    jumpPostureBlockedReason(unit);
  if (blocked) {
    // MegaMek 48fcb2f64 `MoveStep.java:2276-2285`: jumping requires !isProne() && !isHullDown().
    return {
      ...legContext,
      validation: {
        valid: false,
        error: blocked,
        mpCost: 0,
        heatGenerated: 0,
      },
    };
  }
  const validation = planMovement({
    grid,
    position: buildRunnerMovementPosition(unitId, unit),
    destination: payload.to,
    newFacing: payload.facing as Facing,
    movementType: payload.movementType,
    capability: legContext.capability,
    currentHeat: validationHeat,
    environmentalConditions,
    movementContext: legContext.movementContext,
    turnRules: legContext.turnRules,
    startsAfterStanding: legContext.startsAfterStanding,
    ...(legContext.reservedCost > 0
      ? { reservedCost: legContext.reservedCost }
      : {}),
  });
  return { ...legContext, validation };
}

interface ICommitValidatedMovementOptions {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  grid: IHexGrid;
  unitId: string;
  unit: IGameState['units'][string];
  payload: IMovementEvent['payload'];
  validationCapability: IMovementCapability;
  mpCost: number;
  heatGenerated: number;
  path?: readonly IHexCoordinate[];
  pathPlanned?: boolean;
  turnRules?: IGroundTurnRules;
  startsAfterStanding?: boolean;
  hullDownExitAttempt?: boolean;
  movementContext?: IMovementCostContext;
  environmentalConditions?: IEnvironmentalConditions;
  optionalRules?: readonly string[];
  d6Roller: () => number;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}

export function commitValidatedMovement(
  options: ICommitValidatedMovementOptions,
): IGameState {
  const {
    currentState,
    events,
    gameId,
    grid,
    unitId,
    unit,
    payload,
    validationCapability,
    mpCost,
    heatGenerated,
    environmentalConditions,
    optionalRules,
    d6Roller,
  } = options;
  const committedPayload = {
    ...payload,
    mpUsed: mpCost,
    heatGenerated,
  };
  const legContext = resolveRunnerLegContext({
    unit,
    to: committedPayload.to,
    movementType: committedPayload.movementType,
    validationCapability,
    environmentalConditions,
    optionalRules,
    turnRules: options.turnRules,
    startsAfterStanding: options.startsAfterStanding,
    hullDownExitAttempt: options.hullDownExitAttempt,
    movementContext: options.movementContext,
  });
  const path = resolveCommittedMovementPath(plannedLeg(options), legContext);
  const baseDecompositionInput = {
    from: unit.position,
    to: committedPayload.to,
    fromFacing: unit.facing as Facing,
    toFacing: committedPayload.facing as Facing,
    movementType: committedPayload.movementType,
    path,
    backward: payload.backward,
    movementCapability: legContext.capability,
    turnRules: legContext.turnRules,
    startsAfterStanding: legContext.startsAfterStanding,
    movementContext: legContext.movementContext,
  };
  const decomposition = decomposeMovementSteps({
    ...baseDecompositionInput,
    mpUsed: resolveDecompositionMpUsedForLateralShift({
      ...baseDecompositionInput,
      mpUsed: committedPayload.mpUsed,
      reservedCost: legContext.reservedCost,
    }),
    grid,
  });
  const mode = movementAnimationModeForType(committedPayload.movementType);
  const reserveOptions = committedMovementDeclaredReserveOptions(
    legContext.committedContext,
  );
  // The unit it was planned for lay down, and has stood up for this move.
  const stood = unit.prone
    ? ({
        standUpAttempt: true,
        standUpSucceeded: true,
        standUpMode: 'normal',
      } as const)
    : {};

  // A second order of the turn records what it adds to the first.
  const { heatGenerated: heatAdded, ...ofTheTurn } = orderOfTheTurn(
    { events, currentState },
    unit,
    { heatGenerated, hexesMoved: decomposition.hexesMoved },
  );
  let nextState = applyMovementEvent(
    endRunnerMovingOn(currentState, unitId),
    unitId,
    {
      ...committedPayload,
      ...ofTheTurn,
      steps: decomposition.steps,
      ...(legContext.hullDownExitAttempt ? { hullDownExitAttempt: true } : {}),
    },
  );
  const convertingNow = hasPendingConversionMovementCost(
    legContext.committedContext.pendingConversion,
  );
  const hasPendingReserves =
    convertingNow ||
    hasPendingAltitudeControlMovementCost(
      legContext.committedContext.pendingAltitudeControl,
    );

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.MovementDeclared,
      nextState.turn,
      GamePhase.Movement,
      {
        unitId,
        from: unit.position,
        to: committedPayload.to,
        facing: committedPayload.facing as Facing,
        movementType: committedPayload.movementType,
        ...(mode ? { mode } : {}),
        path,
        ...(payload.backward ? { backward: true } : {}),
        mpUsed: committedPayload.mpUsed,
        heatGenerated: heatAdded,
        ...reserveOptions,
        ...stood,
        ...ofTheTurn,
        straightHexes: decomposition.straightHexes,
        turningMpCost: decomposition.turningMpCost,
        netDisplacement: decomposition.netDisplacement,
        steps: decomposition.steps,
        ...(legContext.hullDownExitAttempt
          ? { hullDownExitAttempt: true }
          : {}),
      },
      unitId,
    ),
  );

  const walked = walkRunnerMovementChecks({
    currentState: nextState,
    events,
    gameId,
    grid,
    declared: {
      unitId,
      from: unit.position,
      to: committedPayload.to,
      facing: committedPayload.facing as Facing,
      movementType: committedPayload.movementType,
      mpUsed: committedPayload.mpUsed,
      heatGenerated: heatAdded,
      path,
      ...stood,
      ...(payload.backward ? { backward: true } : {}),
      ...(ofTheTurn.afterFall ? ofTheTurn : {}),
    },
    fromFacing: unit.facing as Facing,
    steps: decomposition.steps,
    capability: legContext.capability,
    ...(convertingNow ? { convertingNow: true } : {}),
    startsAfterStanding: legContext.startsAfterStanding,
    environmentalConditions,
    optionalRules,
    d6Roller,
    manifestsByUnit: options.manifestsByUnit,
  });
  nextState = walked.state;
  // A unit that fell on the way rolls nothing more.
  const moved = entryAt(nextState.units, unitId);
  const fell = moved.destroyed || (walked.ended !== undefined && moved.prone);

  if (!fell) {
    nextState = queueMovementDamagePSRs({
      currentState: nextState,
      events,
      gameId,
      unitId,
      movementType: committedPayload.movementType,
      sprint: {
        mpUsed: committedPayload.mpUsed,
        capability: legContext.capability,
        grid,
        destination: committedPayload.to,
      },
      movementMode: legContext.capability.movementMode,
      unitHeightProfile: legContext.capability.unitHeightProfile,
      mekLegProfile: legContext.capability.mekLegProfile,
      standUpLegProfile:
        legContext.capability.standUpCapability?.standUpLegProfile,
      ...(convertingNow ? { convertingNow: true } : {}),
      steps: decomposition.steps,
    });
  }
  if (!walked.ended && !moved.destroyed) {
    nextState = applyRunnerExtremeGravity(nextState, options, {
      movementType: committedPayload.movementType,
      mpUsed: committedPayload.mpUsed,
      path,
      capability: legContext.capability,
    });
  }
  if (!minesMetOnTheWay(currentState, committedPayload)) {
    nextState = applyMovementMinefieldEffects({
      currentState: nextState,
      events,
      gameId,
      grid,
      unitId,
      steps: walked.ended
        ? groundEntries(walked.ended.path)
        : decomposition.steps,
      d6Roller,
      manifestsByUnit: options.manifestsByUnit,
    });
  }
  if (!fell) {
    nextState = queueMovementTerrainPSRs({
      currentState: nextState,
      events,
      gameId,
      grid,
      unitId,
      movementType: committedPayload.movementType,
      steps: decomposition.steps,
      planned: walked.queued,
    });
  }
  if (hasPendingReserves) {
    const movedUnit = nextState.units[unitId];
    if (movedUnit) {
      nextState = {
        ...nextState,
        units: {
          ...nextState.units,
          [unitId]: clearPendingAltitudeControlMovementCost(
            clearPendingConversionMovementCost({ ...movedUnit }),
          ),
        },
      };
    }
  }
  return nextState;
}

function resolveCommittedMovementPath(
  options: ICommitValidatedMovementOptions,
  legContext: IRunnerLegContext,
): readonly IHexCoordinate[] {
  const { grid, unitId, unit, payload, mpCost } = options;
  const to = payload.to;
  const movementType = payload.movementType;

  if (options.path !== undefined) {
    return normalizeMovementEventPath(unit.position, to, options.path);
  }

  const isGroundMoveWithDisplacement =
    options.pathPlanned !== true &&
    movementType !== MovementType.Jump &&
    movementType !== MovementType.Stationary &&
    !hexEquals(unit.position, to);
  if (isGroundMoveWithDisplacement) {
    const planned = planMovement({
      grid,
      position: buildRunnerMovementPosition(unitId, unit),
      destination: to,
      newFacing: payload.facing as Facing,
      movementType,
      capability: legContext.capability,
      currentHeat: unit.heat,
      environmentalConditions: options.environmentalConditions,
      movementContext: legContext.movementContext,
      turnRules: legContext.turnRules,
      startsAfterStanding: legContext.startsAfterStanding,
      ...(legContext.reservedCost > 0
        ? { reservedCost: legContext.reservedCost }
        : {}),
    });
    if (planned.valid && planned.path !== undefined) {
      return normalizeMovementEventPath(unit.position, to, planned.path);
    }
  }

  return buildMovementEventPath({
    grid,
    from: unit.position,
    to,
    movementType,
    capability: legContext.capability,
    maxCost: Math.max(
      0,
      Math.min(
        mpCost,
        maxMovementCostForCapability(legContext.capability, movementType),
      ) - legContext.reservedCost,
    ),
    movementContext: legContext.movementContext,
  });
}
