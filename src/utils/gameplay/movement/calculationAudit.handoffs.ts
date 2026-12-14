/**
 * External handoff comparison stages for the read-only movement calculation
 * audit (search, reachable, preview, plus delegation to validation/commit).
 */
import type { IHexCoordinate, IMovementRangeHex } from '@/types/gameplay';
import type { ICalculationStage } from '@/utils/validation/calculationAudit';

import type {
  IMovementAuditObservations,
  IMovementAuditPreviewObservation,
  IMovementAuditSearchObservation,
  IMovementAuditStepTrace,
  IMovementAuditTotals,
} from './calculationAudit.types';

import {
  appendCommitValidationStages,
  appendCommittedStages,
  appendPathComparisonStages,
  appendValidationStages,
  expectedMpForScope,
} from './calculationAudit.commitHandoffs';
import { mpStage } from './calculationAudit.path';

export interface IHandoffComparisonContext {
  readonly path: readonly IHexCoordinate[];
  readonly isJump: boolean;
  readonly steps: readonly IMovementAuditStepTrace[];
  readonly totals: IMovementAuditTotals;
  readonly reservedProvided: boolean;
  readonly observations: IMovementAuditObservations;
}

export function appendMovementHandoffStages(
  stages: ICalculationStage[],
  ctx: IHandoffComparisonContext,
): void {
  const { observations } = ctx;
  if ('search' in observations && observations.search !== undefined) {
    appendSearchStages(stages, ctx, observations.search);
  }
  if ('reachable' in observations && observations.reachable !== undefined) {
    appendReachableStages(stages, ctx, observations.reachable);
  }
  if ('preview' in observations && observations.preview !== undefined) {
    appendPreviewStages(stages, ctx, observations.preview);
  }
  if ('validation' in observations && observations.validation !== undefined) {
    appendValidationStages(stages, ctx, observations.validation);
  }
  if (
    'commitValidation' in observations &&
    observations.commitValidation !== undefined
  ) {
    appendCommitValidationStages(stages, ctx, observations.commitValidation);
  }
  if ('committed' in observations && observations.committed !== undefined) {
    appendCommittedStages(stages, ctx, observations.committed);
  }
}

function appendSearchStages(
  stages: ICalculationStage[],
  ctx: IHandoffComparisonContext,
  search: IMovementAuditSearchObservation | null,
): void {
  const expected = search
    ? expectedMpForScope(
        ctx.totals,
        search.includesFinalFacing,
        search.includesReserved,
      )
    : ctx.totals.arrivalTotalMp;
  const rule = 'Compare movement search MP against audited path MP';
  if (!search || search.supported === false) {
    stages.push(
      mpStage('movement.handoff.search.mp', rule, expected, null, {
        reason: search?.reason ?? 'Movement search returned no route',
      }),
    );
    return;
  }
  if (search.path !== undefined) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.search',
      ctx.path,
      search.path,
      ctx.isJump,
    );
  }
  stages.push(
    mpStage(
      'movement.handoff.search.mp',
      rule,
      expected,
      search.mpCost,
      search.reason ? { reason: search.reason } : undefined,
    ),
  );
}

function appendReachableStages(
  stages: ICalculationStage[],
  ctx: IHandoffComparisonContext,
  reachable: IMovementRangeHex | null,
): void {
  const mpRule =
    'Compare reachable projection MP against audited arrival-facing path MP';
  if (!reachable) {
    stages.push(
      mpStage(
        'movement.handoff.reachable.mp',
        mpRule,
        ctx.totals.arrivalTotalMp,
        null,
        { reason: 'Reachable projection returned null' },
      ),
    );
    return;
  }
  if (reachable.path !== undefined) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.reachable',
      ctx.path,
      reachable.path,
      ctx.isJump,
    );
  }

  const lastStep = ctx.steps[ctx.steps.length - 1];
  if (!ctx.isJump && lastStep) {
    if (reachable.terrainCost !== undefined) {
      stages.push(
        mpStage(
          'movement.handoff.reachable.final_step_terrain',
          'Compare reachable final-step terrain cost against audited final step',
          lastStep.breakdown.terrainCost,
          reachable.terrainCost,
        ),
      );
    }
    if (reachable.elevationCost !== undefined) {
      stages.push(
        mpStage(
          'movement.handoff.reachable.final_step_elevation',
          'Compare reachable final-step elevation cost against audited final step',
          lastStep.breakdown.elevationCost,
          reachable.elevationCost,
        ),
      );
    }
  }

  if (
    !ctx.isJump &&
    (reachable.reachable || reachable.turningCost !== undefined)
  ) {
    stages.push(
      mpStage(
        'movement.handoff.reachable.turning',
        'Compare reachable arrival turning cost against audited arrival turning MP',
        ctx.totals.arrivalTurningMp,
        reachable.turningCost ?? 0,
      ),
    );
  }

  const hasProjectedReserve =
    reachable.standUpCost !== undefined ||
    reachable.hullDownExitCost !== undefined ||
    reachable.conversionMpCost !== undefined ||
    reachable.altitudeControlMpCost !== undefined;
  if (
    hasProjectedReserve ||
    (ctx.reservedProvided && (ctx.totals.reservedMp ?? 0) > 0)
  ) {
    const projectedReserve =
      (reachable.standUpCost ?? 0) +
      (reachable.hullDownExitCost ?? 0) +
      (reachable.conversionMpCost ?? 0) +
      (reachable.altitudeControlMpCost ?? 0);
    stages.push(
      mpStage(
        'movement.handoff.reachable.reserved',
        'Compare reachable posture/conversion/altitude reserve against audited reserved MP',
        ctx.reservedProvided ? ctx.totals.reservedMp : null,
        projectedReserve,
        !ctx.reservedProvided
          ? {
              reason:
                'Reachable projection carries reserved MP not supplied as an audit observation',
            }
          : undefined,
      ),
    );
  }

  stages.push(
    mpStage(
      'movement.handoff.reachable.mp',
      mpRule,
      ctx.totals.arrivalTotalMp,
      reachable.mpCost,
      reachable.blockedReason ? { reason: reachable.blockedReason } : undefined,
    ),
  );
}

function appendPreviewStages(
  stages: ICalculationStage[],
  ctx: IHandoffComparisonContext,
  preview: IMovementAuditPreviewObservation | null,
): void {
  const expected = preview
    ? expectedMpForScope(
        ctx.totals,
        preview.includesFinalFacing,
        preview.includesReserved,
      )
    : ctx.totals.arrivalTotalMp;
  const mpRule = 'Compare preview/routing MP against audited path MP';
  if (!preview || preview.supported === false) {
    stages.push(
      mpStage('movement.handoff.preview.mp', mpRule, expected, null, {
        reason: preview?.reason ?? 'Preview/routing returned no legal leg',
      }),
    );
    return;
  }
  if (preview.path !== undefined) {
    appendPathComparisonStages(
      stages,
      'movement.handoff.preview',
      ctx.path,
      preview.path,
      ctx.isJump,
      preview.pathExcludesStart === true,
    );
  }
  if (preview.turningCost !== undefined) {
    stages.push(
      mpStage(
        'movement.handoff.preview.turning',
        'Compare preview turning MP against audited turning MP',
        preview.includesFinalFacing
          ? ctx.totals.totalTurningMp
          : ctx.totals.arrivalTurningMp,
        preview.turningCost,
      ),
    );
  }
  stages.push(
    mpStage(
      'movement.handoff.preview.mp',
      mpRule,
      expected,
      preview.mpCost,
      preview.reason ? { reason: preview.reason } : undefined,
    ),
  );
}
