import type {
  Facing,
  IGameSession,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IMovementStep,
  IUnitGameState,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { GameEventType, MovementType } from '@/types/gameplay';

import {
  hasPendingConversionMovementCost,
  pendingConversionMovementCost,
} from './conversionAccounting';
import {
  movementCostContextForCapability,
  movementCostContextForStep,
  type IMovementCostContext,
} from './costContext';
import { pilotMovementFacts } from './costContext';
import {
  decomposeMovementSteps,
  resolveDecompositionMpUsedForLateralShift,
} from './eventPathDecomposition';
import {
  planExtremeGravityCheck,
  type IExtremeGravityCheck,
} from './extremeGravity';
import { groundTurnRulesForUnit } from './groundTurnRules';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
  type IDeclaredConversionEvidence,
} from './lateralShift';
import { hexesMovedSinceGearChange } from './mixedMove';
import { planRunningWithDamagePSR } from './runningDamagePsr';
import { planSprintBoosterPSRs } from './sprint';
import {
  hasPendingStandaloneStandUp,
  resolveStandingPostureAccounting,
} from './standaloneStandUp';
import { planMovementTerrainEffectSteps } from './terrainPsrTriggers';
import {
  vehicleControlGear,
  withVehicleControlChecks,
  type IPlannedMovementCheck,
} from './vehicleControlChecks';

export type { IPlannedMovementCheck } from './vehicleControlChecks';

/** One committed interactive movement, as declared. */
export interface IInteractiveMovementTerrainInput {
  readonly grid: IHexGrid;
  /** The declared movement (`MovementDeclared` payload). */
  readonly declared: IMovementDeclaredPayload;
  /** The unit's facing before it moved. */
  readonly fromFacing: Facing;
  /** The unit after the declaration applied (stand-up and jump unstick included). */
  readonly mover: IUnitGameState;
  readonly capability?: IMovementCapability;
}

/**
 * The extreme gravity check the declared move owes, if any. It is rolled as
 * the move is made (`extremeGravityEvents`), not with the queued checks.
 */
export function planDeclaredExtremeGravity(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
): IExtremeGravityCheck | null {
  const { capability, declared, grid, mover } = input;
  const unit = resolveTerrainMover(
    mover,
    session.units.find((entry) => entry.id === declared.unitId),
  );
  return planExtremeGravityCheck({
    unitId: declared.unitId,
    unit,
    movementType: declared.movementType,
    mpUsed: declared.mpUsed,
    path: declared.path,
    capability: resolveEffectiveMovementCapability(unit, capability, declared),
    grid,
  });
}

/**
 * The single movement-check planner for interactive movement: the
 * running-with-damage roll (`planRunningWithDamagePSR`, on the last step)
 * first, then the sprint booster rolls (`planSprintBoosterPSRs`), then the
 * terrain effects (`planMovementTerrainEffectSteps`). Commit rolls terrain
 * checks where they are met (`walkMovementChecks`) and the others after the
 * move. Steps come from the canonical
 * decomposition of the declared path. Sequenced-turn battles (producer 4)
 * use the producer-4 skid rules (`planSkiddingPSRs`).
 */
export function planInteractiveMovementChecks(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
  startSequence: number,
): readonly IPlannedMovementCheck[] {
  const plan = planInteractiveMovement(session, input, startSequence);
  return [...plan.endChecks, ...plan.terrainChecks];
}

/** A declared move's steps and its checks, split by when they are rolled. */
export interface IInteractiveMovementPlan {
  readonly steps: readonly IMovementStep[];
  /** Rolled after the whole move: gravity, running damage, sprint boosters. */
  readonly endChecks: readonly IPlannedMovementCheck[];
  /** Met on the way, in step order. */
  readonly terrainChecks: readonly IPlannedMovementCheck[];
}

export function planInteractiveMovement(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
  startSequence: number,
): IInteractiveMovementPlan {
  const { capability, declared, fromFacing, grid, mover } = input;
  const sessionUnit = session.units.find((unit) => unit.id === declared.unitId);
  const effectiveMover = resolveTerrainMover(mover, sessionUnit);
  const declaredConversion: IDeclaredConversionEvidence = {
    conversionStepCount: declared.conversionStepCount,
    conversionMpCost: declared.conversionMpCost,
  };
  const effectiveCapability = resolveEffectiveMovementCapability(
    effectiveMover,
    capability,
    declaredConversion,
  );
  const turnRules = groundTurnRulesForUnit(effectiveMover, effectiveCapability);
  const standingAccounting = resolveDeclaredStandingAccounting(
    session,
    declared,
    effectiveCapability,
    startSequence,
  );
  const movementContext = buildDecompositionMovementContext(
    session,
    declared,
    effectiveMover,
    effectiveCapability,
  );
  const decompositionMpUsed = resolveDecompositionMpUsed({
    declared,
    fromFacing,
    effectiveCapability,
    turnRules,
    standingAccounting,
    movementContext,
  });

  const { steps } = decomposeMovementSteps({
    from: declared.from,
    to: declared.to,
    fromFacing,
    toFacing: declared.facing,
    movementType: declared.movementType,
    mpUsed: decompositionMpUsed,
    path: declared.path,
    backward: declared.backward,
    backwardHexes: declared.backwardHexes,
    grid,
    movementCapability: effectiveCapability,
    turnRules,
    startsAfterStanding: standingAccounting.startsAfterStanding,
    movementContext,
  });
  const declaredConvertingNow = hasPendingConversionMovementCost(
    pendingConversionMovementCost({
      pendingConversionStepCount: declared.conversionStepCount,
      pendingConversionMpCost: declared.conversionMpCost,
    }),
  );
  const runningDamage = planRunningWithDamagePSR({
    unitId: declared.unitId,
    unit: effectiveMover,
    movementType: declared.movementType,
    steps,
    movementMode: effectiveCapability?.movementMode,
    unitHeightProfile: effectiveCapability?.unitHeightProfile,
    mekLegProfile: effectiveCapability?.mekLegProfile,
    standUpLegProfile:
      effectiveCapability?.standUpCapability?.standUpLegProfile,
    ...(declaredConvertingNow ? { convertingNow: true } : {}),
  });
  const lastStep = steps[steps.length - 1];
  const gravity = planDeclaredExtremeGravity(session, input);
  const endChecks: readonly IPlannedMovementCheck[] = [
    ...(gravity && lastStep
      ? [{ effect: { kind: 'psr' as const, psr: gravity.psr }, step: lastStep }]
      : []),
    ...(runningDamage && lastStep
      ? [
          {
            effect: { kind: 'psr' as const, psr: runningDamage },
            step: lastStep,
          },
        ]
      : []),
    ...(lastStep
      ? planSprintBoosterPSRs({
          unitId: declared.unitId,
          unit: effectiveMover,
          movementType: declared.movementType,
          mpUsed: declared.mpUsed,
          capability: effectiveCapability,
          heatPenalty: getHeatMovementPenalty(effectiveMover.heat),
          stepIndex: lastStep.index,
          grid,
          destination: declared.to,
        }).map((psr) => ({
          effect: { kind: 'psr' as const, psr },
          step: lastStep,
        }))
      : []),
  ];
  const terrainChecks = withVehicleControlChecks(
    {
      grid,
      unitId: declared.unitId,
      unit: effectiveMover,
      movementType: declared.movementType,
      steps,
      ...vehicleControlGear(declared, effectiveCapability),
    },
    planMovementTerrainEffectSteps({
      grid,
      unitId: declared.unitId,
      unit: effectiveMover,
      movementType: declared.movementType,
      movementMode: effectiveCapability?.movementMode,
      unitHeightProfile: effectiveCapability?.unitHeightProfile,
      optionalRules: session.config.optionalRules,
      events: session.events,
      ...(declared.afterFall
        ? {
            hexesBefore:
              (declared.hexesMoved ?? 0) -
              hexesMovedSinceGearChange(
                declared.path ?? [],
                declared.backwardHexes,
              ),
          }
        : {}),
      ...(declaredConvertingNow ? { convertingNow: true } : {}),
      ...(session.currentState.sequencedTurns === true
        ? { sequencedTurnSkids: true }
        : {}),
      ...(standingAccounting.startsAfterStanding
        ? { startsAfterStanding: true }
        : {}),
      steps,
    }),
  );
  return { steps, endChecks, terrainChecks };
}

function resolveTerrainMover(
  mover: IUnitGameState,
  sessionUnit: IGameSession['units'][number] | undefined,
): IUnitGameState {
  const needsUnitType =
    mover.unitType === undefined && sessionUnit?.unitType !== undefined;
  const needsTonnage =
    mover.tonnage === undefined && sessionUnit?.tonnage !== undefined;
  const needsAbilities =
    mover.abilities === undefined && sessionUnit?.abilities !== undefined;
  const needsIsQuad =
    mover.isQuad === undefined && sessionUnit?.isQuad !== undefined;
  const needsIsTripod =
    mover.isTripod === undefined && sessionUnit?.isTripod !== undefined;
  if (
    !needsUnitType &&
    !needsTonnage &&
    !needsAbilities &&
    !needsIsQuad &&
    !needsIsTripod
  ) {
    return mover;
  }
  return {
    ...mover,
    ...(needsUnitType ? { unitType: sessionUnit.unitType } : {}),
    ...(needsTonnage ? { tonnage: sessionUnit.tonnage } : {}),
    ...(needsAbilities ? { abilities: sessionUnit.abilities } : {}),
    ...(needsIsQuad ? { isQuad: sessionUnit.isQuad } : {}),
    ...(needsIsTripod ? { isTripod: sessionUnit.isTripod } : {}),
  };
}

function resolveEffectiveMovementCapability(
  mover: IUnitGameState,
  capability: IMovementCapability | undefined,
  declaredConversion?: IDeclaredConversionEvidence,
): IMovementCapability | undefined {
  return resolveMovementCapabilityWithUnitLegProfile(
    mover,
    capability,
    declaredConversion,
  );
}

function hadPendingStandaloneStandUpBeforeDeclared(
  session: IGameSession,
  declared: IMovementDeclaredPayload,
  startSequence: number,
): boolean {
  const boundedLength = Math.min(startSequence, session.events.length);
  const lastIndex = boundedLength - 1;
  const lastEvent = lastIndex >= 0 ? session.events[lastIndex] : undefined;
  const lastPayload = lastEvent?.payload as
    | IMovementDeclaredPayload
    | undefined;
  const endExclusive =
    lastEvent?.type === GameEventType.MovementDeclared &&
    lastPayload?.unitId === declared.unitId
      ? lastIndex
      : boundedLength;
  return hasPendingStandaloneStandUp(session, declared.unitId, endExclusive);
}

function resolveDeclaredStandingAccounting(
  session: IGameSession,
  declared: IMovementDeclaredPayload,
  effectiveCapability: IMovementCapability | undefined,
  startSequence: number,
): {
  readonly standingCost: number;
  readonly startsAfterStanding: boolean;
} {
  const startedProne =
    declared.standUpAttempt === true && declared.standUpSucceeded !== false;
  const startedHullDown =
    declared.hullDownExitAttempt === true && !startedProne;
  const hasJustStood =
    !startedProne &&
    !startedHullDown &&
    hadPendingStandaloneStandUpBeforeDeclared(session, declared, startSequence);

  if (!effectiveCapability) {
    const isGroundMove =
      declared.movementType !== MovementType.Jump &&
      declared.movementType !== MovementType.Stationary;
    return {
      standingCost: 0,
      startsAfterStanding: isGroundMove && (startedProne || hasJustStood),
    };
  }

  const accounting = resolveStandingPostureAccounting({
    unit: { prone: startedProne, hullDown: startedHullDown },
    capability: effectiveCapability,
    movementType: declared.movementType,
    standUpMode: declared.standUpMode,
    hasJustStood,
  });
  return {
    standingCost: accounting.standingCost,
    startsAfterStanding: accounting.startsAfterStanding,
  };
}

function buildDecompositionMovementContext(
  session: IGameSession,
  declared: IMovementDeclaredPayload,
  mover: IUnitGameState,
  effectiveCapability: IMovementCapability | undefined,
): IMovementCostContext {
  const lateralShiftUnit = lateralShiftUnitContextForUnit(
    mover,
    effectiveCapability,
    {
      conversionStepCount: declared.conversionStepCount,
      conversionMpCost: declared.conversionMpCost,
    },
  );
  const stepDefaults = {
    environmentalConditions: session.config.environmentalConditions,
    optionalRules: session.config.optionalRules,
    ...pilotMovementFacts(mover),
    lateralShiftUnit,
  };
  const baseContext: IMovementCostContext = effectiveCapability
    ? movementCostContextForCapability(
        declared.movementType,
        effectiveCapability,
        stepDefaults,
      )
    : {
        declaredMovementType: declared.movementType,
        ...(stepDefaults.environmentalConditions !== undefined
          ? { environmentalConditions: stepDefaults.environmentalConditions }
          : {}),
        ...(stepDefaults.optionalRules !== undefined
          ? { optionalRules: stepDefaults.optionalRules }
          : {}),
        ...(stepDefaults.pilotAbilities !== undefined
          ? { pilotAbilities: stepDefaults.pilotAbilities }
          : {}),
        ...(stepDefaults.animalMimicGait !== undefined
          ? { animalMimicGait: stepDefaults.animalMimicGait }
          : {}),
        ...(stepDefaults.environmentalSpecialty !== undefined
          ? { environmentalSpecialty: stepDefaults.environmentalSpecialty }
          : {}),
        ...(stepDefaults.vehicleTerrain !== undefined
          ? { vehicleTerrain: stepDefaults.vehicleTerrain }
          : {}),
        ...(lateralShiftUnit !== undefined ? { lateralShiftUnit } : {}),
      };
  return movementCostContextForStep(baseContext, true);
}

function resolveDecompositionMpUsed(input: {
  readonly declared: IMovementDeclaredPayload;
  readonly fromFacing: Facing;
  readonly effectiveCapability: IMovementCapability | undefined;
  readonly turnRules: ReturnType<typeof groundTurnRulesForUnit>;
  readonly standingAccounting: {
    readonly standingCost: number;
    readonly startsAfterStanding: boolean;
  };
  readonly movementContext: IMovementCostContext;
}): number {
  const {
    declared,
    effectiveCapability,
    fromFacing,
    movementContext,
    standingAccounting,
    turnRules,
  } = input;
  return resolveDecompositionMpUsedForLateralShift({
    from: declared.from,
    to: declared.to,
    fromFacing,
    toFacing: declared.facing,
    movementType: declared.movementType,
    mpUsed: declared.mpUsed,
    path: declared.path,
    backward: declared.backward,
    movementCapability: effectiveCapability,
    turnRules,
    startsAfterStanding: standingAccounting.startsAfterStanding,
    movementContext,
    reservedCost:
      standingAccounting.standingCost +
      (declared.conversionMpCost ?? 0) +
      (declared.altitudeControlMpCost ?? 0),
  });
}
