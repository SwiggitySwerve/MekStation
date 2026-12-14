import type {
  Facing,
  IGameEvent,
  IGameSession,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import { createPSRTriggeredEvent, createUnitStuckEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import {
  hasPendingConversionMovementCost,
  pendingConversionMovementCost,
} from './movement/conversionAccounting';
import {
  movementCostContextForCapability,
  movementCostContextForStep,
  type IMovementCostContext,
} from './movement/costContext';
import {
  decomposeMovementSteps,
  resolveDecompositionMpUsedForLateralShift,
} from './movement/eventPathDecomposition';
import { groundTurnRulesForUnit } from './movement/groundTurnRules';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
  type IDeclaredConversionEvidence,
} from './movement/lateralShift';
import { planRunningWithDamagePSR } from './movement/runningDamagePsr';
import {
  hasPendingStandaloneStandUp,
  resolveStandingPostureAccounting,
} from './movement/standaloneStandUp';
import {
  planMovementTerrainEffects,
  type MovementTerrainEffect,
} from './movement/terrainPsrTriggers';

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
 * Build the movement PSR events for one interactive movement from the shared
 * producers, numbered from `startSequence`: the running-with-damage roll
 * (`planRunningWithDamagePSR`) first, then the terrain effects
 * (`planMovementTerrainEffects`), the order the runner queues them in. Steps
 * come from the canonical decomposition of the declared path; the
 * `MovementDeclared` payload itself is not changed.
 */
export function buildInteractiveMovementTerrainEvents(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
  startSequence: number,
): readonly IGameEvent[] {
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
  const effects: readonly MovementTerrainEffect[] = [
    ...(runningDamage ? [{ kind: 'psr' as const, psr: runningDamage }] : []),
    ...planMovementTerrainEffects({
      grid,
      unitId: declared.unitId,
      unit: effectiveMover,
      movementType: declared.movementType,
      movementMode: effectiveCapability?.movementMode,
      unitHeightProfile: effectiveCapability?.unitHeightProfile,
      ...(declaredConvertingNow ? { convertingNow: true } : {}),
      steps,
    }),
  ];
  const piloting = sessionUnit?.piloting;
  const { turn } = session.currentState;

  return effects.map((effect, offset) => {
    const sequence = startSequence + offset;
    if (effect.kind === 'stuck') {
      return createUnitStuckEvent(
        session.id,
        sequence,
        turn,
        GamePhase.Movement,
        declared.unitId,
        effect.reason,
        effect.reasonCode,
      );
    }
    const { psr } = effect;
    return createPSRTriggeredEvent({
      gameId: session.id,
      sequence,
      turn,
      phase: GamePhase.Movement,
      unitId: declared.unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
      reasonCode: psr.reasonCode,
      ...projectPsrTriggerTarget(psr),
    });
  });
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
    pilotAbilities: mover.abilities,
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

/**
 * Append the terrain events for the movement the session just declared. The
 * last event must be that unit's `MovementDeclared`; call this once, right
 * after `declareMovement` and before the movement is locked.
 */
export function appendInteractiveMovementTerrainEffects(
  session: IGameSession,
  options: {
    readonly grid: IHexGrid;
    readonly unitId: string;
    readonly fromFacing: Facing;
    readonly capability?: IMovementCapability;
  },
): IGameSession {
  const last = session.events[session.events.length - 1];
  const declared = last?.payload as IMovementDeclaredPayload | undefined;
  if (
    last?.type !== GameEventType.MovementDeclared ||
    declared?.unitId !== options.unitId
  ) {
    throw new Error(
      `Terrain effects need ${options.unitId}'s MovementDeclared as the last event`,
    );
  }

  const events = buildInteractiveMovementTerrainEvents(
    session,
    {
      grid: options.grid,
      declared,
      fromFacing: options.fromFacing,
      mover: session.currentState.units[options.unitId],
      capability: options.capability,
    },
    session.events.length,
  );
  return events.reduce((next, event) => appendEvent(next, event), session);
}
