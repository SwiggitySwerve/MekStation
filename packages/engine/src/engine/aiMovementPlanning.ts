import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { requestAIMovement, type IAIPlayer } from '@/simulation/ai/IAIPlayer';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { pendingAltitudeControlMovementCost } from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  buildCommittedMovementContext,
  committedMovementDeclaredReserveOptions,
  committedMovementPlanReservedCost,
  type ICommittedMovementContext,
  type IMovementDeclaredReserveOptions,
} from '@/utils/gameplay/movement/commitValidationContext';
import { pendingConversionMovementCost } from '@/utils/gameplay/movement/conversionAccounting';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import {
  buildMovementEventPath,
  maxMovementCostForCapability,
} from '@/utils/gameplay/movement/eventPath';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import { lateralShiftUnitContextForUnit } from '@/utils/gameplay/movement/lateralShift';
import {
  hasPendingStandaloneStandUp,
  jumpPostureBlockedReason,
} from '@/utils/gameplay/movement/standaloneStandUp';
import {
  planMovement,
  type IPlannedMovement,
} from '@/utils/gameplay/movement/validation';

import { toAIUnitState } from './GameEngine.helpers';

export interface IAIMovementTurn {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly botPlayer: IAIPlayer;
  readonly weapons: readonly IWeapon[];
  readonly gunnery: number;
}

export function chooseAIMovement(
  input: IAIMovementTurn,
): IMovementEvent | null {
  const {
    session,
    grid,
    unitId,
    unit,
    weapons,
    gunnery,
    botPlayer,
    capability,
  } = input;
  const aiUnit = toAIUnitState(unit, weapons, gunnery, {
    hasJustStood: hasPendingStandaloneStandUp(session, unitId),
  });
  return requestAIMovement(botPlayer, aiUnit, grid, capability, session.config);
}

interface IAIMovementProposal {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly moveEvent: IMovementEvent;
  readonly capability: IMovementCapability;
}

function resolveAIProposalCommittedContext(
  input: IAIMovementProposal,
  hasJustStood: boolean,
): ICommittedMovementContext {
  return buildCommittedMovementContext({
    unit: input.unit,
    capability: input.capability,
    movementType: input.moveEvent.payload.movementType,
    hasJustStood,
    environmentalConditions: input.session.config.environmentalConditions,
  })!;
}

function proposalCostContext(
  { session, unit, moveEvent }: IAIMovementProposal,
  effectiveCapability: IMovementCapability,
) {
  return movementCostContextForCapability(
    moveEvent.payload.movementType,
    effectiveCapability,
    {
      pilotAbilities: unit.abilities,
      environmentalConditions: session.config.environmentalConditions,
      optionalRules: session.config.optionalRules,
      lateralShiftUnit: lateralShiftUnitContextForUnit(
        unit,
        effectiveCapability,
      ),
    },
  );
}

export function declaredAIMovementReserveOptions(
  unit: Pick<
    IUnitGameState,
    | 'pendingConversionStepCount'
    | 'pendingConversionMpCost'
    | 'pendingAltitudeControlStepCount'
    | 'pendingAltitudeControlMpCost'
  >,
): IMovementDeclaredReserveOptions {
  return committedMovementDeclaredReserveOptions({
    pendingConversion: pendingConversionMovementCost(unit),
    pendingAltitudeControl: pendingAltitudeControlMovementCost(unit),
  });
}

export function declaredAIMovementPath(
  input: IAIMovementProposal,
  validation: IPlannedMovement,
): readonly IHexCoordinate[] {
  const { grid, unit, moveEvent } = input;
  const committedContext = resolveAIProposalCommittedContext(
    input,
    hasPendingStandaloneStandUp(input.session, input.unitId),
  );
  const effectiveCapability = committedContext.movementCapability;
  const reservedCost = committedMovementPlanReservedCost(
    { unit, movementType: moveEvent.payload.movementType },
    committedContext,
  );
  return (
    validation.path ??
    buildMovementEventPath({
      grid,
      capability: effectiveCapability,
      from: unit.position,
      to: moveEvent.payload.to,
      movementType: moveEvent.payload.movementType,
      maxCost: Math.max(
        0,
        Math.min(
          validation.mpCost,
          maxMovementCostForCapability(
            effectiveCapability,
            moveEvent.payload.movementType,
          ),
        ) - reservedCost,
      ),
      movementContext: proposalCostContext(input, effectiveCapability),
    })
  );
}

/**
 * Plan and validate an AI movement step through `planMovement` with shared
 * commit-context unit-family turning rules, posture + pending conversion /
 * altitude-control MP reservation, and `startsAfterStanding` free initial turns
 * (`buildCommittedMovementContext`, `committedMovementPlanReservedCost`:
 * MegaMek `48fcb2f64` `GetUpStep.java:61-64`, `TurnStep.java:76-96`,
 * `ConvertModeStep.java:61-67`, `UpStep.java:61-84`, `MoveStep.java:575,899,2278-2279`,
 * `QuadVee.java:412-429`, `Mek.java:1397-1404`).
 */
export function planAuthoritativeAIMovement(
  input: IAIMovementProposal,
): IPlannedMovement {
  const { session, grid, unitId, unit, moveEvent } = input;
  const hasJustStood = hasPendingStandaloneStandUp(session, unitId);
  const committedContext = resolveAIProposalCommittedContext(
    input,
    hasJustStood,
  );
  const effectiveCapability = committedContext.movementCapability;
  if (moveEvent.payload.movementType === MovementType.Jump) {
    const error = jumpPostureBlockedReason(unit, hasJustStood);
    if (error) return { valid: false, error, mpCost: 0, heatGenerated: 0 };
  }

  const turnRules = groundTurnRulesForUnit(unit, effectiveCapability);
  const { startsAfterStanding } = committedContext;
  const reservedCost = committedMovementPlanReservedCost(
    { unit, movementType: moveEvent.payload.movementType },
    committedContext,
  );

  return planMovement({
    grid,
    position: {
      unitId,
      coord: unit.position,
      facing: unit.facing,
      prone: unit.prone ?? false,
      isStuck: unit.isStuck ?? false,
      ...(unit.canUnstickByJumping === true
        ? { canUnstickByJumping: true }
        : {}),
    },
    destination: moveEvent.payload.to,
    newFacing: moveEvent.payload.facing as Facing,
    movementType: moveEvent.payload.movementType,
    capability: effectiveCapability,
    currentHeat: unit.heat,
    environmentalConditions: session.config.environmentalConditions,
    movementContext: proposalCostContext(input, effectiveCapability),
    turnRules,
    startsAfterStanding,
    ...(reservedCost > 0 ? { reservedCost } : {}),
  });
}
