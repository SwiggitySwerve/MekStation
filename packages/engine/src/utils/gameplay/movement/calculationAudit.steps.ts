/**
 * Per-step entry and turning trace plus empty/jump path tracing for the
 * read-only movement calculation audit.
 */
import type { ICalculationStage } from '@/utils/validation/calculationAudit';

import {
  AXIAL_DIRECTION_DELTAS,
  type Facing,
  type IHexCoordinate,
} from '@/types/gameplay';

import type {
  IMovementAuditStepTrace,
  IMovementAuditTotals,
  IMovementCalculationAuditInput,
} from './calculationAudit.types';

import { hexDistance, hexEquals } from '../hexMath';
import {
  appendLateralStepStages,
  resolveAuditedLateralShift,
  resolveAuditedTurnRules,
} from './calculationAudit.lateral';
import {
  appendGroundPathTotals,
  appendReservedStage,
  intStage,
  mpStage,
} from './calculationAudit.path';
import {
  getMovementStepCostBreakdown,
  movementCostContextForStep,
} from './calculations';
import { groundTurnMpCost, hexesEnteredAlongPath } from './eventPath';

export function auditEmptyPath(
  stages: ICalculationStage[],
): IMovementAuditTotals {
  stages.push(
    intStage({
      id: 'movement.path.hexes',
      unit: 'hexes',
      rule: 'Movement path must contain at least the starting hex',
      expected: null,
      actual: 0,
      reason: 'Movement path is empty',
    }),
    mpStage(
      'movement.path.mp',
      'Total movement path MP requires a non-empty path',
      null,
      null,
      { reason: 'Movement path is empty' },
    ),
  );
  return {
    hexes: 0,
    entryMp: null,
    arrivalTurningMp: null,
    finalFacingTurningMp: null,
    totalTurningMp: null,
    reservedMp: null,
    arrivalTotalMp: null,
    totalMp: null,
  };
}

export function auditJumpPath(
  input: IMovementCalculationAuditInput,
  stages: ICalculationStage[],
): IMovementAuditTotals {
  if (input.observations?.steps && input.observations.steps.length > 0) {
    stages.push(
      mpStage(
        'movement.step.1.unsupported',
        'Ground per-step terrain breakdown does not apply to point-to-point jump',
        null,
        null,
        {
          reason: 'Ground step cost breakdown is unsupported for jump movement',
        },
      ),
    );
  }

  const from = input.path[0];
  const to = input.path[input.path.length - 1];
  const jumpDistance = hexDistance(from, to);

  stages.push(
    intStage({
      id: 'movement.jump.distance',
      unit: 'hexes',
      rule: 'Jump MP equals straight-line hex distance (MoveStep.java:757-760)',
      expected: jumpDistance,
      actual: hexesEnteredAlongPath(input.path),
    }),
    mpStage(
      'movement.jump.terrain',
      'Jump ignores ground terrain MP modifiers (MoveStep.java:757-760)',
      0,
      0,
    ),
    mpStage(
      'movement.jump.elevation',
      'Jump ignores per-level ground elevation MP modifiers (MoveStep.java:757-760)',
      0,
      0,
    ),
    mpStage(
      'movement.jump.turning',
      'Turning while jumping costs 0 MP (TurnStep.java:77)',
      0,
      0,
    ),
  );

  const reservedMp = appendReservedStage(stages, input.reserved);
  const totalMp = reservedMp === null ? null : jumpDistance + reservedMp;
  stages.push(
    mpStage(
      'movement.path.mp',
      'Total jump MP equals jump distance plus observed reserves',
      totalMp,
      totalMp,
      {
        inputs: {
          jumpDistance,
          ...(input.reserved !== undefined ? { reservedMp } : {}),
        },
      },
    ),
  );

  return {
    hexes: jumpDistance,
    entryMp: jumpDistance,
    arrivalTurningMp: 0,
    finalFacingTurningMp: 0,
    totalTurningMp: 0,
    reservedMp,
    arrivalTotalMp: totalMp,
    totalMp,
  };
}

export function auditGroundPath(
  input: IMovementCalculationAuditInput,
  stages: ICalculationStage[],
  steps: IMovementAuditStepTrace[],
  context: NonNullable<IMovementCalculationAuditInput['context']>,
  startsMove: boolean,
): IMovementAuditTotals {
  const { grid, path, movementType, startsAfterStanding } = input;
  const turnRules = resolveAuditedTurnRules(input);
  const hasFromFacing =
    input.fromFacing !== undefined && input.fromFacing !== null;
  const trackTurning =
    input.fromFacing !== undefined || input.toFacing !== undefined;
  const lateral = resolveAuditedLateralShift({
    input,
    context,
    startsMove,
    hasFromFacing,
    turnRules,
  });

  let currentFacing: Facing | null = hasFromFacing
    ? (input.fromFacing as Facing)
    : null;
  let turnsAreFree = startsAfterStanding === true;
  let stepEntrySum: number | null = 0;
  let stepTurnSum: number | null = hasFromFacing ? 0 : null;
  let firstBlockedReason: string | undefined;
  const stepEntryInputs: Record<string, number | null> = {};
  const stepTurnInputs: Record<string, number | null> = {};

  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const isFirstStep = startsMove && i === 1;
    const stepObs = input.observations?.steps?.[i - 1] ?? undefined;
    const distance = hexDistance(from, to);

    if (!hexEquals(from, to) && distance !== 1) {
      stages.push(
        intStage({
          id: `movement.step.${i}.adjacency`,
          unit: 'hexes',
          rule: 'Each ground movement step must enter an adjacent hex',
          expected: 1,
          actual: distance,
        }),
      );
    }

    const breakdown = getMovementStepCostBreakdown(
      grid,
      to,
      movementType,
      from,
      movementCostContextForStep(context, isFirstStep),
    );
    if (breakdown.blockedReason && !firstBlockedReason) {
      firstBlockedReason = breakdown.blockedReason;
    }

    const componentSum =
      breakdown.baseCost + breakdown.terrainCost + breakdown.elevationCost;
    stages.push(
      mpStage(
        `movement.step.${i}.base`,
        'Ground step base entry cost (MoveStep.java:3293)',
        breakdown.baseCost,
        stepObs?.baseCost ?? breakdown.baseCost,
      ),
      mpStage(
        `movement.step.${i}.terrain`,
        'Ground step terrain cost sum (Hex.java:677-683, MoveStep.java:3405-3472)',
        breakdown.terrainCost,
        stepObs?.terrainCost ?? breakdown.terrainCost,
      ),
      mpStage(
        `movement.step.${i}.elevation`,
        'Ground step elevation change cost (MoveStep.java:3475-3577)',
        breakdown.elevationCost,
        stepObs?.elevationCost ?? breakdown.elevationCost,
      ),
      mpStage(
        `movement.step.${i}.subtotal`,
        'Ground step subtotal equals base + terrain + elevation',
        componentSum,
        breakdown.mpCost,
        {
          inputs: {
            baseCost: breakdown.baseCost,
            terrainCost: breakdown.terrainCost,
            elevationCost: breakdown.elevationCost,
          },
          ...(breakdown.blockedReason
            ? { reason: breakdown.blockedReason }
            : {}),
        },
      ),
    );

    const finiteStepEntry = Number.isFinite(breakdown.mpCost)
      ? breakdown.mpCost
      : null;
    if (stepObs?.mpCost !== undefined) {
      stages.push(
        mpStage(
          `movement.step.${i}.observed`,
          'Compare externally observed step entry MP against production step subtotal',
          finiteStepEntry,
          stepObs.mpCost,
          stepObs.reason ? { reason: stepObs.reason } : undefined,
        ),
      );
    }

    stepEntryInputs[`step${i}`] = finiteStepEntry;
    stepEntrySum =
      finiteStepEntry !== null && stepEntrySum !== null
        ? stepEntrySum + finiteStepEntry
        : null;

    const requiredFacing = facingForAdjacentTransition(from, to);
    let stepTurnMp: number | null = null;
    if (trackTurning) {
      if (!hasFromFacing || currentFacing === null) {
        stages.push(
          mpStage(
            `movement.step.${i}.turn`,
            'Ground step turning MP requires an observed starting facing',
            null,
            stepObs?.turningCost ?? null,
            { reason: 'Starting facing not observed' },
          ),
        );
        stepTurnSum = null;
      } else if (requiredFacing === null) {
        stages.push(
          mpStage(
            `movement.step.${i}.turn`,
            'Ground step turning MP requires an adjacent hex transition',
            null,
            stepObs?.turningCost ?? null,
            {
              reason:
                'Non-adjacent ground step has no single facing transition',
            },
          ),
        );
        stepTurnSum = null;
      } else if (lateral !== null) {
        stepTurnMp = 0;
        appendLateralStepStages({
          stages,
          stepIndex: i,
          lateral,
          observedTurningCost: stepObs?.turningCost,
        });
        turnsAreFree = false;
        stepTurnInputs[`step${i}Turn`] = 0;
      } else {
        stepTurnMp = turnsAreFree
          ? 0
          : groundTurnMpCost(currentFacing, requiredFacing, turnRules);
        stages.push(
          mpStage(
            `movement.step.${i}.turn`,
            'Ground step turning MP (TurnStep.java:76-96, MoveStep.java:575)',
            stepTurnMp,
            stepObs?.turningCost ?? stepTurnMp,
          ),
        );
        currentFacing = requiredFacing;
        turnsAreFree = false;
        if (stepTurnSum !== null) stepTurnSum += stepTurnMp;
        stepTurnInputs[`step${i}Turn`] = stepTurnMp;
      }

      const stepTotalMp =
        finiteStepEntry !== null && stepTurnMp !== null
          ? finiteStepEntry + stepTurnMp + (lateral?.surcharge ?? 0)
          : null;
      stages.push(
        mpStage(
          `movement.step.${i}.total`,
          lateral !== null
            ? 'Forward lateral step total equals entry subtotal plus lateral surcharge (MoveStep.java:899, SideStepStep.java:47-58)'
            : 'Ground step total equals entry subtotal plus step turning MP (MoveStep.java:899)',
          stepTotalMp,
          lateral !== null ? lateral.prodStepCost : stepTotalMp,
          {
            inputs: {
              entryMp: finiteStepEntry,
              turnMp: stepTurnMp,
              ...(lateral !== null
                ? { lateralSurchargeMp: lateral.surcharge }
                : {}),
            },
            ...(lateral !== null && breakdown.blockedReason
              ? { reason: breakdown.blockedReason }
              : {}),
          },
        ),
      );
      steps.push({
        stepIndex: i,
        from,
        to,
        isFirstStep,
        breakdown,
        requiredFacing,
        turnMp: stepTurnMp,
        ...(lateral !== null ? { lateralSurchargeMp: lateral.surcharge } : {}),
        stepTotalMp,
      });
    } else {
      steps.push({
        stepIndex: i,
        from,
        to,
        isFirstStep,
        breakdown,
        requiredFacing,
        turnMp: null,
        stepTotalMp: finiteStepEntry,
      });
    }
  }

  return appendGroundPathTotals({
    input,
    stages,
    context,
    startsMove,
    trackTurning,
    hasFromFacing,
    currentFacing,
    turnsAreFree,
    turnRules,
    lateral,
    stepEntrySum,
    stepTurnSum,
    stepEntryInputs,
    stepTurnInputs,
    firstBlockedReason,
  });
}

function facingForAdjacentTransition(
  from: IHexCoordinate,
  to: IHexCoordinate,
): Facing | null {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  for (let i = 0; i < AXIAL_DIRECTION_DELTAS.length; i++) {
    const delta = AXIAL_DIRECTION_DELTAS[i];
    if (delta.q === dq && delta.r === dr) return i as Facing;
  }
  return null;
}
