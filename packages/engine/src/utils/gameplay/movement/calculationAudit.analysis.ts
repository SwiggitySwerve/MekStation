/**
 * Cancellation detection, handoff classification and summary finalization for
 * the read-only movement calculation audit.
 */
import {
  summarizeCalculations,
  type ICalculationStage,
} from '@/utils/validation/calculationAudit';

import type {
  IMovementAuditCancellation,
  IMovementAuditStepTrace,
  IMovementAuditTotals,
  IMovementCalculationAudit,
  MovementAuditHandoff,
} from './calculationAudit.types';

export function finalizeMovementAudit(
  stages: readonly ICalculationStage[],
  steps: readonly IMovementAuditStepTrace[],
  totals: IMovementAuditTotals,
): IMovementCalculationAudit {
  const summary = summarizeCalculations(stages);
  const earliestFinding =
    summary.firstFinding === null
      ? null
      : (stages.find((stage) => stage.id === summary.firstFinding) ?? null);
  const earliestHandoff = earliestFinding
    ? handoffForMovementStageId(earliestFinding.id)
    : null;
  const cancellations = detectMovementAuditCancellations(stages, steps.length);
  const unsupportedOrMissingStages = stages.filter(
    (stage) => stage.status === 'missing' || stage.status === 'invalid',
  );

  return {
    stages,
    summary,
    steps,
    totals,
    earliestFinding,
    earliestHandoff,
    cancellations,
    unsupportedOrMissingStages,
  };
}

export function handoffForMovementStageId(
  stageId: string,
): MovementAuditHandoff | null {
  if (stageId.startsWith('movement.step.')) return 'step';
  if (
    stageId.startsWith('movement.path.') ||
    stageId.startsWith('movement.jump.')
  ) {
    return 'path';
  }
  if (stageId.startsWith('movement.handoff.search.')) return 'search';
  if (stageId.startsWith('movement.handoff.reachable.')) return 'reachable';
  if (stageId.startsWith('movement.handoff.preview.')) return 'preview';
  if (stageId.startsWith('movement.handoff.validation.')) return 'validation';
  if (stageId.startsWith('movement.handoff.commit_validation.')) {
    return 'commit_validation';
  }
  if (stageId.startsWith('movement.handoff.committed.')) return 'committed';
  return null;
}

export function detectMovementAuditCancellations(
  stages: readonly ICalculationStage[],
  stepCount: number,
): readonly IMovementAuditCancellation[] {
  const byId = new Map<string, ICalculationStage>();
  for (const stage of stages) byId.set(stage.id, stage);

  const scopes: Array<{
    readonly aggregateId: string;
    readonly contributorIds: readonly string[];
  }> = [];

  const observedStepIds: string[] = [];
  const stepTurnIds: string[] = [];
  const stepLateralIds: string[] = [];
  for (let i = 1; i <= stepCount; i++) {
    const components = [
      `movement.step.${i}.base`,
      `movement.step.${i}.terrain`,
      `movement.step.${i}.elevation`,
    ];
    scopes.push({
      aggregateId: `movement.step.${i}.subtotal`,
      contributorIds: components,
    });
    if (byId.has(`movement.step.${i}.observed`)) {
      scopes.push({
        aggregateId: `movement.step.${i}.observed`,
        contributorIds: components,
      });
    }
    observedStepIds.push(`movement.step.${i}.observed`);
    stepTurnIds.push(`movement.step.${i}.turn`);
    stepLateralIds.push(`movement.step.${i}.lateral_surcharge`);
  }

  for (const aggregateId of [
    'movement.path.entry',
    'movement.handoff.search.mp',
    'movement.handoff.reachable.mp',
    'movement.handoff.preview.mp',
    'movement.handoff.validation.mp',
    'movement.handoff.commit_validation.mp',
    'movement.handoff.committed.mp',
  ]) {
    scopes.push({
      aggregateId,
      contributorIds: [...observedStepIds, ...stepTurnIds, ...stepLateralIds],
    });
  }

  scopes.push(
    {
      aggregateId: 'movement.handoff.reachable.mp',
      contributorIds: [
        'movement.handoff.reachable.final_step_terrain',
        'movement.handoff.reachable.final_step_elevation',
        'movement.handoff.reachable.turning',
        'movement.handoff.reachable.reserved',
      ],
    },
    {
      aggregateId: 'movement.path.arrival_mp',
      contributorIds: [
        'movement.path.entry',
        'movement.path.turning.arrival',
        'movement.path.lateral_surcharge',
        'movement.path.reserved',
      ],
    },
    {
      aggregateId: 'movement.path.mp',
      contributorIds: [
        'movement.path.entry',
        'movement.path.turning.arrival',
        'movement.path.turning.final_facing',
        'movement.path.lateral_surcharge',
        'movement.path.reserved',
      ],
    },
  );

  const cancellations: IMovementAuditCancellation[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    const aggregate = byId.get(scope.aggregateId);
    if (!aggregate || aggregate.rawDelta === null) continue;

    const differing = scope.contributorIds
      .map((id) => byId.get(id))
      .filter(
        (stage): stage is ICalculationStage =>
          stage !== undefined &&
          stage.status === 'different' &&
          stage.rawDelta !== null &&
          stage.rawDelta !== 0,
      );
    if (differing.length < 2) continue;

    const hasPositive = differing.some((stage) => (stage.rawDelta ?? 0) > 0);
    const hasNegative = differing.some((stage) => (stage.rawDelta ?? 0) < 0);
    if (!hasPositive || !hasNegative) continue;

    const grossDelta = differing.reduce(
      (sum, stage) => sum + Math.abs(stage.rawDelta ?? 0),
      0,
    );
    const netDelta = differing.reduce(
      (sum, stage) => sum + (stage.rawDelta ?? 0),
      0,
    );
    if (Math.abs(aggregate.rawDelta) >= grossDelta) continue;

    const stageIds = differing.map((stage) => stage.id);
    const dedupeKey = `${aggregate.id}|${stageIds.join(',')}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    cancellations.push({
      aggregateStageId: aggregate.id,
      earliestStageId: stageIds[0],
      stageIds,
      netDelta,
      grossDelta,
    });
  }

  return cancellations;
}
