/**
 * Single-step forward lateral shift resolution and stage builders for the
 * read-only movement calculation audit. Delegates legality, surcharge and
 * production step pricing to the shared owners in `lateralShift.ts` and
 * `groundTurnRules.ts`.
 *
 * Parity citations pinned to MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek`, `config/reference-policy/derivation.json`), under
 * `megamek/src/megamek/common/`:
 * - `moves/MovePath.java:271-292` (`canShift`: QuadMek excluding vehicle-mode
 *   or converting QuadVee, BipedMek + Maneuvering Ace, intact TripodMek with
 *   `countBadLegs() == 0`, non-jumping).
 * - `moves/LateralStep.java:50-66` (forward lateral step preserves facing).
 * - `moves/SideStepStep.java:47-58` (`+0` for QuadMek + MA, `+1` otherwise).
 */
import type { Facing, IMovementCapability } from '@/types/gameplay';
import type {
  ICalculationStage,
  ICalculationStageInput,
} from '@/utils/validation/calculationAudit';

import { MovementType } from '@/types/gameplay';
import { calculationStage } from '@/utils/validation/calculationAudit';

import type { IMovementCalculationAuditInput } from './calculationAudit.types';
import type { IMovementCostContext } from './calculations';
import type { IGroundTurnRules } from './groundTurnRules';

import { movementCostContextForStep } from './calculations';
import { resolveGroundTurnRules } from './groundTurnRules';
import {
  calculateSingleForwardLateralShiftCost,
  resolveSingleForwardLateralShiftSurcharge,
  type LateralShiftSurcharge,
} from './lateralShift';

export interface IAuditedLateralShift {
  readonly surcharge: LateralShiftSurcharge;
  readonly prodStepCost: number;
}

export function resolveAuditedTurnRules(
  input: Pick<IMovementCalculationAuditInput, 'capability' | 'turnRules'>,
): IGroundTurnRules | undefined {
  return resolveGroundTurnRules(input.capability, input.turnRules);
}

/**
 * Resolve single-step forward lateral shift eligibility and production step
 * cost when both starting and declared final facings are observed.
 * Never guesses when `fromFacing` or `toFacing` is unobserved.
 */
export function resolveAuditedLateralShift(params: {
  readonly input: IMovementCalculationAuditInput;
  readonly context: IMovementCostContext;
  readonly startsMove: boolean;
  readonly hasFromFacing: boolean;
  readonly turnRules: IGroundTurnRules | undefined;
}): IAuditedLateralShift | null {
  const { input, context, startsMove, hasFromFacing, turnRules } = params;
  if (
    !hasFromFacing ||
    input.toFacing === undefined ||
    input.toFacing === null ||
    input.path.length !== 2
  ) {
    return null;
  }

  const declaredMovementType: MovementType =
    context.declaredMovementType ??
    (input.movementType === 'jump'
      ? MovementType.Jump
      : input.movementType === 'run'
        ? MovementType.Run
        : MovementType.Walk);

  const movementCapability = resolveAuditMovementCapability(input);
  const surcharge = resolveSingleForwardLateralShiftSurcharge({
    from: input.path[0],
    to: input.path[1],
    fromFacing: input.fromFacing as Facing,
    toFacing: input.toFacing,
    movementType: declaredMovementType,
    path: input.path,
    movementCapability,
    turnRules,
    startsAfterStanding: input.startsAfterStanding,
    movementContext: context,
  });
  if (surcharge === null) return null;

  const prodStepCost = calculateSingleForwardLateralShiftCost(
    {
      grid: input.grid,
      from: input.path[0],
      to: input.path[1],
      movementType: input.movementType,
      movementContext: movementCostContextForStep(context, startsMove),
    },
    surcharge,
  );
  return { surcharge, prodStepCost };
}

export function appendLateralStepStages(params: {
  readonly stages: ICalculationStage[];
  readonly stepIndex: number;
  readonly lateral: IAuditedLateralShift;
  readonly observedTurningCost: number | null | undefined;
}): void {
  const { stages, stepIndex, lateral, observedTurningCost } = params;
  stages.push(
    lateralMpStage(
      `movement.step.${stepIndex}.turn`,
      'Forward lateral shift preserves facing with 0 turning MP (LateralStep.java:60-65, SideStepStep.java:47-58)',
      0,
      observedTurningCost ?? 0,
    ),
    lateralMpStage(
      `movement.step.${stepIndex}.lateral_surcharge`,
      'Forward lateral shift surcharge (MovePath.java:271-292, SideStepStep.java:47-58)',
      lateral.surcharge,
      lateral.surcharge,
    ),
  );
}

export function appendLateralPathTurningStages(params: {
  readonly stages: ICalculationStage[];
  readonly stepTurnSum: number | null;
  readonly stepTurnInputs: Record<string, number | null>;
}): {
  readonly arrival: number | null;
  readonly finalFacing: number;
  readonly total: number | null;
} {
  const { stages, stepTurnSum, stepTurnInputs } = params;
  stages.push(
    lateralMpStage(
      'movement.path.turning.arrival',
      'Forward lateral shift preserves facing with 0 arrival turning MP (LateralStep.java:60-65)',
      stepTurnSum,
      0,
      Object.keys(stepTurnInputs).length > 0
        ? { inputs: stepTurnInputs }
        : undefined,
    ),
    lateralMpStage(
      'movement.path.turning.final_facing',
      'Forward lateral shift preserves declared final facing with 0 turning MP (LateralStep.java:60-65)',
      0,
      0,
    ),
    lateralMpStage(
      'movement.path.turning.total',
      'Total turning MP equals arrival turning plus final facing turn',
      stepTurnSum,
      0,
      {
        inputs: {
          arrivalTurningMp: stepTurnSum,
          finalFacingTurningMp: 0,
        },
      },
    ),
  );
  return {
    arrival: stepTurnSum !== null ? 0 : null,
    finalFacing: 0,
    total: stepTurnSum !== null ? 0 : null,
  };
}

export function appendLateralPathSurchargeStage(params: {
  readonly stages: ICalculationStage[];
  readonly lateral: IAuditedLateralShift;
  readonly entryMp: number | null;
}): void {
  const { stages, lateral, entryMp } = params;
  const observedSurcharge =
    Number.isFinite(lateral.prodStepCost) && entryMp !== null
      ? lateral.prodStepCost - entryMp
      : lateral.surcharge;
  stages.push(
    lateralMpStage(
      'movement.path.lateral_surcharge',
      'Path forward lateral shift surcharge (MovePath.java:271-292, SideStepStep.java:47-58)',
      lateral.surcharge,
      observedSurcharge,
    ),
  );
}

function lateralMpStage(
  id: string,
  rule: string,
  expected: number | null | undefined,
  actual: number | null | undefined,
  extra?: Pick<ICalculationStageInput, 'inputs' | 'reason'>,
): ICalculationStage {
  return calculationStage({
    id,
    unit: 'MP',
    rule,
    policy: 'integer',
    expected,
    actual,
    ...extra,
  });
}

function resolveAuditMovementCapability(
  input: Pick<IMovementCalculationAuditInput, 'capability' | 'movementType'>,
): IMovementCapability | undefined {
  if (input.capability !== undefined) {
    if (
      input.capability.movementMode === undefined &&
      input.movementType !== 'run' &&
      input.movementType !== 'jump'
    ) {
      return { ...input.capability, movementMode: input.movementType };
    }
    return input.capability;
  }
  if (
    input.movementType !== 'walk' &&
    input.movementType !== 'run' &&
    input.movementType !== 'jump'
  ) {
    return {
      walkMP: 0,
      runMP: 0,
      jumpMP: 0,
      movementMode: input.movementType,
    };
  }
  return undefined;
}
