/**
 * Path-level entry, turning, reserved and total MP audit stages for ground
 * movement. Delegates all pricing to production movement owners.
 */
import type { Facing } from '@/types/gameplay';
import type {
  ICalculationStage,
  ICalculationStageInput,
} from '@/utils/validation/calculationAudit';

import { calculationStage } from '@/utils/validation/calculationAudit';

import type {
  IMovementAuditReservedObservation,
  IMovementAuditTotals,
  IMovementCalculationAuditInput,
} from './calculationAudit.types';
import type { IGroundTurnRules } from './groundTurnRules';

import {
  appendLateralPathSurchargeStage,
  appendLateralPathTurningStages,
  type IAuditedLateralShift,
} from './calculationAudit.lateral';
import { calculatePathMovementCost } from './calculations';
import {
  calculateFinalFacingTurningMpCost,
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
  groundTurnMpCost,
  hexesEnteredAlongPath,
} from './eventPath';

export function intStage(
  input: Omit<ICalculationStageInput, 'policy'>,
): ICalculationStage {
  return calculationStage({ ...input, policy: 'integer' });
}

export function mpStage(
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

export interface IGroundPathTotalsInput {
  readonly input: IMovementCalculationAuditInput;
  readonly stages: ICalculationStage[];
  readonly context: NonNullable<IMovementCalculationAuditInput['context']>;
  readonly startsMove: boolean;
  readonly trackTurning: boolean;
  readonly hasFromFacing: boolean;
  readonly currentFacing: Facing | null;
  readonly turnsAreFree: boolean;
  readonly turnRules: IGroundTurnRules | undefined;
  readonly lateral: IAuditedLateralShift | null;
  readonly stepEntrySum: number | null;
  readonly stepTurnSum: number | null;
  readonly stepEntryInputs: Record<string, number | null>;
  readonly stepTurnInputs: Record<string, number | null>;
  readonly firstBlockedReason: string | undefined;
}

export function appendGroundPathTotals(
  params: IGroundPathTotalsInput,
): IMovementAuditTotals {
  const { input, stages, trackTurning, hasFromFacing } = params;
  const expectedHexes = Math.max(0, input.path.length - 1);
  stages.push(
    intStage({
      id: 'movement.path.hexes',
      unit: 'hexes',
      rule: 'Hexes entered along path equals step count (MoveStep.java:580)',
      expected: expectedHexes,
      actual: hexesEnteredAlongPath(input.path),
    }),
  );

  const prodPathEntry = calculatePathMovementCost(
    input.grid,
    input.path,
    input.movementType,
    params.context,
    { startsMove: params.startsMove },
  );
  stages.push(
    mpStage(
      'movement.path.entry',
      'Path entry MP equals sum of step entry subtotals (MoveStep.java:899)',
      params.stepEntrySum ?? (params.firstBlockedReason ? Infinity : null),
      prodPathEntry,
      {
        ...(Object.keys(params.stepEntryInputs).length > 0
          ? { inputs: params.stepEntryInputs }
          : {}),
        ...(params.firstBlockedReason
          ? { reason: params.firstBlockedReason }
          : {}),
      },
    ),
  );
  const entryMp = Number.isFinite(prodPathEntry) ? prodPathEntry : null;

  const turning = trackTurning
    ? appendGroundTurningTotals(params)
    : { arrival: null, finalFacing: null, total: null };

  const { lateral } = params;
  if (lateral !== null) {
    appendLateralPathSurchargeStage({ stages, lateral, entryMp });
  }

  const reservedMp = appendReservedStage(stages, input.reserved);
  const lateralSurchargeMp = lateral !== null ? lateral.surcharge : 0;
  const arrivalTotalMp = sumNullableIntegers([
    entryMp,
    trackTurning ? turning.arrival : 0,
    lateralSurchargeMp,
    reservedMp,
  ]);
  const totalMp = sumNullableIntegers([
    entryMp,
    trackTurning ? turning.total : 0,
    lateralSurchargeMp,
    reservedMp,
  ]);
  const actualLateralTotalMp =
    lateral !== null &&
    Number.isFinite(lateral.prodStepCost) &&
    reservedMp !== null
      ? lateral.prodStepCost + reservedMp
      : null;

  if (input.toFacing !== undefined) {
    stages.push(
      mpStage(
        'movement.path.arrival_mp',
        lateral !== null
          ? 'Arrival-facing lateral path MP equals entry + lateral surcharge + reserves'
          : 'Arrival-facing path MP equals entry + arrival turning + reserves',
        arrivalTotalMp,
        lateral !== null ? actualLateralTotalMp : arrivalTotalMp,
        {
          inputs: {
            entryMp,
            arrivalTurningMp: trackTurning ? turning.arrival : 0,
            ...(lateral !== null
              ? { lateralSurchargeMp: lateral.surcharge }
              : {}),
            ...(input.reserved !== undefined ? { reservedMp } : {}),
          },
        },
      ),
    );
  }

  stages.push(
    mpStage(
      'movement.path.mp',
      lateral !== null
        ? 'Total forward lateral path MP equals entry + lateral surcharge + reserves (MoveStep.java:899, SideStepStep.java:47-58)'
        : trackTurning
          ? 'Total movement path MP equals entry + turning + reserves (MoveStep.java:899)'
          : 'Movement path MP equals entry + reserves (facing unobserved)',
      totalMp,
      lateral !== null ? actualLateralTotalMp : totalMp,
      {
        inputs: {
          entryMp,
          ...(trackTurning ? { turningMp: turning.total } : {}),
          ...(lateral !== null
            ? { lateralSurchargeMp: lateral.surcharge }
            : {}),
          ...(input.reserved !== undefined ? { reservedMp } : {}),
        },
      },
    ),
  );

  return {
    hexes: expectedHexes,
    entryMp,
    arrivalTurningMp: hasFromFacing ? turning.arrival : null,
    finalFacingTurningMp: turning.finalFacing,
    totalTurningMp: hasFromFacing ? turning.total : null,
    ...(lateral !== null ? { lateralSurchargeMp: lateral.surcharge } : {}),
    reservedMp,
    arrivalTotalMp,
    totalMp,
  };
}

function appendGroundTurningTotals(params: IGroundPathTotalsInput): {
  readonly arrival: number | null;
  readonly finalFacing: number | null;
  readonly total: number | null;
} {
  const { input, stages, hasFromFacing, stepTurnSum, turnRules, lateral } =
    params;
  if (!hasFromFacing) {
    stages.push(
      mpStage(
        'movement.path.turning.arrival',
        'Arrival turning MP requires an observed starting facing',
        null,
        null,
        { reason: 'Starting facing not observed' },
      ),
    );
    if (input.toFacing !== undefined) {
      stages.push(
        mpStage(
          'movement.path.turning.final_facing',
          'Final facing turning MP requires an observed starting facing',
          null,
          null,
          { reason: 'Starting facing not observed' },
        ),
        mpStage(
          'movement.path.turning.total',
          'Total turning MP requires observed starting and final facings',
          null,
          null,
          { reason: 'Starting facing not observed' },
        ),
      );
    }
    return { arrival: null, finalFacing: null, total: null };
  }

  if (lateral !== null) {
    return appendLateralPathTurningStages({
      stages,
      stepTurnSum,
      stepTurnInputs: params.stepTurnInputs,
    });
  }

  const fromFacing = input.fromFacing as Facing;
  const arrivalFacing = facingForPathEnd(input.path, fromFacing);
  const prodArrival = calculateGroundPathTurningMpCost({
    path: input.path,
    fromFacing,
    toFacing: arrivalFacing,
    startsAfterStanding: input.startsAfterStanding,
    turnRules,
  });
  stages.push(
    mpStage(
      'movement.path.turning.arrival',
      'Path arrival turning MP equals sum of step turns (TurnStep.java:76-96)',
      stepTurnSum,
      prodArrival,
      Object.keys(params.stepTurnInputs).length > 0
        ? { inputs: params.stepTurnInputs }
        : undefined,
    ),
  );
  const arrival = stepTurnSum !== null ? prodArrival : null;

  if (input.toFacing === null) {
    stages.push(
      mpStage(
        'movement.path.turning.final_facing',
        'Final facing turning MP requires an observed declared final facing',
        null,
        null,
        { reason: 'Declared final facing not observed' },
      ),
      mpStage(
        'movement.path.turning.total',
        'Total turning MP requires an observed declared final facing',
        null,
        null,
        { reason: 'Declared final facing not observed' },
      ),
    );
    return { arrival, finalFacing: null, total: null };
  }

  if (input.toFacing === undefined) {
    return { arrival, finalFacing: null, total: arrival };
  }

  const expectedFinal = params.turnsAreFree
    ? 0
    : groundTurnMpCost(
        params.currentFacing ?? arrivalFacing,
        input.toFacing,
        turnRules,
      );
  const prodFinal = calculateFinalFacingTurningMpCost({
    path: input.path,
    fromFacing,
    toFacing: input.toFacing,
    startsAfterStanding: input.startsAfterStanding,
    turnRules,
  });
  stages.push(
    mpStage(
      'movement.path.turning.final_facing',
      'Final facing turn MP from arrival facing to declared facing (TurnStep.java:76-96)',
      expectedFinal,
      prodFinal,
    ),
  );

  const prodTotal = calculateGroundPathTurningMpCost({
    path: input.path,
    fromFacing,
    toFacing: input.toFacing,
    startsAfterStanding: input.startsAfterStanding,
    turnRules,
  });
  const expectedTotal =
    stepTurnSum !== null ? stepTurnSum + expectedFinal : null;
  stages.push(
    mpStage(
      'movement.path.turning.total',
      'Total turning MP equals arrival turning plus final facing turn',
      expectedTotal,
      prodTotal,
      {
        inputs: {
          arrivalTurningMp: stepTurnSum,
          finalFacingTurningMp: expectedFinal,
        },
      },
    ),
  );
  return {
    arrival,
    finalFacing: prodFinal,
    total: expectedTotal !== null ? prodTotal : null,
  };
}

export function appendReservedStage(
  stages: ICalculationStage[],
  reserved: number | IMovementAuditReservedObservation | null | undefined,
): number | null {
  if (reserved === undefined) return 0;

  if (reserved === null) {
    stages.push(
      mpStage(
        'movement.path.reserved',
        'Reserved posture/conversion/altitude MP must be observed when required',
        null,
        null,
        { reason: 'Reserved movement MP not observed' },
      ),
    );
    return null;
  }

  if (typeof reserved === 'number') {
    const stage = mpStage(
      'movement.path.reserved',
      'Observed reserved posture/conversion/altitude MP (GetUpStep.java:62-63)',
      reserved,
      reserved,
    );
    stages.push(stage);
    return stage.status === 'exact' ? reserved : null;
  }

  const inputs: Record<string, number | null | undefined> = {};
  let sum: number | null = 0;
  for (const [key, value] of [
    ['standing', reserved.standing],
    ['conversion', reserved.conversion],
    ['altitudeControl', reserved.altitudeControl],
  ] as const) {
    if (value === undefined) continue;
    inputs[key] = value;
    sum =
      typeof value === 'number' && Number.isSafeInteger(value) && sum !== null
        ? sum + value
        : null;
  }
  const hasComponents = Object.keys(inputs).length > 0;
  const expected = hasComponents ? sum : (reserved.total ?? null);
  const actual = reserved.total !== undefined ? reserved.total : expected;
  const stage = mpStage(
    'movement.path.reserved',
    'Reserved posture/conversion/altitude MP equals component sum (GetUpStep.java:62-63)',
    expected,
    actual,
    {
      ...(hasComponents ? { inputs } : {}),
      ...(reserved.reason ? { reason: reserved.reason } : {}),
    },
  );
  stages.push(stage);
  return stage.status === 'exact' && stage.actual !== null
    ? stage.actual
    : null;
}

function sumNullableIntegers(
  values: readonly (number | null)[],
): number | null {
  let total = 0;
  for (const value of values) {
    if (value === null || !Number.isSafeInteger(value)) return null;
    total += value;
  }
  return total;
}
