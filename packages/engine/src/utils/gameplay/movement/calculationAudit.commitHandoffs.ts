/**
 * Validation, commit-validation and committed-event handoff comparison stages
 * for the read-only movement calculation audit.
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type { ICalculationStage } from '@/utils/validation/calculationAudit';

import type {
  IMovementAuditCommittedEventObservation,
  IMovementAuditTotals,
  IMovementAuditValidationObservation,
} from './calculationAudit.types';
import type { CommittedMovementValidationResult } from './commitValidation';

import { hexEquals } from '../hexMath';
import { intStage, mpStage } from './calculationAudit.path';
import { hexesEnteredAlongPath } from './eventPath';

export interface ICommitHandoffContext {
  readonly path: readonly IHexCoordinate[];
  readonly isJump: boolean;
  readonly totals: IMovementAuditTotals;
}

export function expectedMpForScope(
  totals: IMovementAuditTotals,
  includesFinalFacing: boolean,
  includesReserved: boolean,
): number | null {
  const withReserved = includesFinalFacing
    ? totals.totalMp
    : totals.arrivalTotalMp;
  if (includesReserved) return withReserved;
  if (withReserved === null || totals.reservedMp === null) return null;
  return withReserved - totals.reservedMp;
}

export function appendPathComparisonStages(
  stages: ICalculationStage[],
  prefix: string,
  expectedPath: readonly IHexCoordinate[],
  observedPath: readonly IHexCoordinate[],
  isJump: boolean,
  pathExcludesStart = false,
): void {
  const fullObserved =
    pathExcludesStart && expectedPath.length > 0
      ? [expectedPath[0], ...observedPath]
      : observedPath;
  const expectedHexes = isJump
    ? hexesEnteredAlongPath(expectedPath)
    : Math.max(0, expectedPath.length - 1);
  const actualHexes = isJump
    ? hexesEnteredAlongPath(fullObserved)
    : Math.max(0, fullObserved.length - 1);

  stages.push(
    intStage({
      id: `${prefix}.steps`,
      unit: 'hexes',
      rule: 'Compare observed path length against audited movement path',
      expected: expectedHexes,
      actual: actualHexes,
    }),
  );
  if (!isJump) {
    stages.push(
      intStage({
        id: `${prefix}.path_mismatch`,
        unit: 'count',
        rule: 'Count coordinate mismatches against audited ground path',
        expected: 0,
        actual: countPathMismatches(expectedPath, fullObserved),
      }),
    );
  }
}

function countPathMismatches(
  expected: readonly IHexCoordinate[],
  actual: readonly IHexCoordinate[],
): number {
  const maxLen = Math.max(expected.length, actual.length);
  let mismatches = 0;
  for (let i = 0; i < maxLen; i++) {
    const a = expected[i];
    const b = actual[i];
    if (!a || !b || !hexEquals(a, b)) mismatches++;
  }
  return mismatches;
}

export function appendValidationStages(
  stages: ICalculationStage[],
  ctx: ICommitHandoffContext,
  validation: IMovementAuditValidationObservation | null,
): void {
  const mpRule =
    'Compare validateMovement/planMovement MP against audited movement MP';
  if (!validation || validation.supported === false) {
    stages.push(
      mpStage(
        'movement.handoff.validation.mp',
        mpRule,
        ctx.totals.totalMp,
        null,
        { reason: validation?.reason ?? 'Validation observation missing' },
      ),
    );
    return;
  }
  if (validation.groundPathMpCost !== undefined) {
    stages.push(
      mpStage(
        'movement.handoff.validation.ground_path_mp',
        'Compare calculateGroundPathMpCost against audited entry + total turning MP',
        expectedMpForScope(ctx.totals, true, false),
        validation.groundPathMpCost,
      ),
    );
  }
  if (validation.path !== undefined) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.validation',
      ctx.path,
      validation.path,
      ctx.isJump,
    );
  }
  const reason = validation.reason ?? validation.error;
  stages.push(
    mpStage(
      'movement.handoff.validation.mp',
      mpRule,
      ctx.totals.totalMp,
      validation.mpCost,
      reason ? { reason } : undefined,
    ),
  );
}

export function appendCommitValidationStages(
  stages: ICalculationStage[],
  ctx: ICommitHandoffContext,
  commitValidation: CommittedMovementValidationResult | null,
): void {
  const mpRule =
    'Compare validateCommittedMovement MP against audited movement MP';
  if (!commitValidation) {
    stages.push(
      mpStage(
        'movement.handoff.commit_validation.mp',
        mpRule,
        ctx.totals.totalMp,
        null,
        { reason: 'Commit validation observation missing' },
      ),
    );
    return;
  }
  if (commitValidation.valid) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.commit_validation',
      ctx.path,
      commitValidation.path,
      ctx.isJump,
    );
    stages.push(
      intStage({
        id: 'movement.handoff.commit_validation.validator_disagreement',
        unit: 'count',
        rule: 'Projection and validateMovement must agree without validatorDisagreement',
        expected: 0,
        actual: commitValidation.validatorDisagreement ? 1 : 0,
        ...(commitValidation.validatorDisagreement
          ? { reason: commitValidation.validatorDisagreement }
          : {}),
      }),
      mpStage(
        'movement.handoff.commit_validation.mp',
        mpRule,
        ctx.totals.totalMp,
        commitValidation.mpCost,
      ),
    );
    return;
  }
  stages.push(
    mpStage(
      'movement.handoff.commit_validation.mp',
      'Compare rejected validateCommittedMovement MP against audited movement MP',
      ctx.totals.totalMp,
      commitValidation.mpCost ?? null,
      { reason: commitValidation.details },
    ),
  );
}

export function appendCommittedStages(
  stages: ICalculationStage[],
  ctx: ICommitHandoffContext,
  committed: IMovementAuditCommittedEventObservation | null,
): void {
  const mpRule =
    'Compare committed MovementDeclared mpUsed against audited movement MP';
  if (!committed) {
    stages.push(
      mpStage(
        'movement.handoff.committed.mp',
        mpRule,
        ctx.totals.totalMp,
        null,
        { reason: 'No committed movement event observed' },
      ),
    );
    return;
  }
  if (committed.path !== undefined) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.committed',
      ctx.path,
      committed.path,
      ctx.isJump,
    );
  }
  if (committed.hexesMoved !== undefined) {
    stages.push(
      intStage({
        id: 'movement.handoff.committed.hexes_moved',
        unit: 'hexes',
        rule: 'Compare committed hexesMoved against hexesEnteredAlongPath (MoveStep.java:580)',
        expected: ctx.totals.hexes,
        actual: committed.hexesMoved,
      }),
    );
  }
  if (committed.turningMpCost !== undefined) {
    stages.push(
      mpStage(
        'movement.handoff.committed.turning',
        'Compare committed turningMpCost against audited total turning MP',
        ctx.totals.totalTurningMp,
        committed.turningMpCost,
      ),
    );
  }
  stages.push(
    mpStage(
      'movement.handoff.committed.mp',
      mpRule,
      ctx.totals.totalMp,
      committed.mpUsed,
      committed.reason ? { reason: committed.reason } : undefined,
    ),
  );
}
