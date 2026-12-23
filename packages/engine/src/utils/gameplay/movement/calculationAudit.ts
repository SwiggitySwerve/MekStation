/**
 * Read-only, opt-in movement calculation audit over actual production values.
 *
 * Delegates all movement cost, turning, and single-step forward lateral shift
 * calculations to existing production owners (`getMovementStepCostBreakdown`,
 * `calculatePathMovementCost`, `calculateGroundPathTurningMpCost`,
 * `calculateFinalFacingTurningMpCost`, `groundTurnMpCost`, `facingForPathEnd`,
 * `hexesEnteredAlongPath`, `resolveSingleForwardLateralShiftSurcharge`,
 * `calculateSingleForwardLateralShiftCost`) and records every stage via
 * `packages/engine/src/utils/validation/calculationAudit.ts` using unique `movement.*` stage
 * IDs and integer MP/hexes/count policies.
 *
 * Parity citations pinned to MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek`, `config/reference-policy/derivation.json`), paths under
 * `megamek/src/megamek/common/`:
 * - Step entry cost (base + terrain + elevation): `moves/MoveStep.java:3257-3577`,
 *   `Hex.java:677-683`.
 * - Path MP accumulation: `moves/MoveStep.java:899` (`addMpUsed(getMp())`).
 * - Jump point-to-point distance cost: `moves/MoveStep.java:757-760`.
 * - Turning MP (standard, jump 0 MP, BA/infantry free, `hasJustStood` free
 *   before first moving step, tripod consecutive turns):
 *   `moves/TurnStep.java:76-96`, `moves/GetUpStep.java:62-63`,
 *   `moves/CarefulStandStep.java:61-67`, `moves/MoveStep.java:575`,
 *   `units/Mek.java:1397-1404`.
 * - Single-step forward lateral shift legality & surcharge:
 *   `moves/MovePath.java:271-292`, `moves/LateralStep.java:50-66`,
 *   `moves/SideStepStep.java:47-58`.
 */
import type { ICalculationStage } from '@/utils/validation/calculationAudit';

import { MovementType } from '@/types/gameplay';

import type {
  IMovementAuditStepTrace,
  IMovementCalculationAudit,
  IMovementCalculationAuditInput,
} from './calculationAudit.types';

import { finalizeMovementAudit } from './calculationAudit.analysis';
import { appendMovementHandoffStages } from './calculationAudit.handoffs';
import {
  auditEmptyPath,
  auditGroundPath,
  auditJumpPath,
} from './calculationAudit.steps';

export {
  observeMovementDeclaredPayload,
  observeMovementInvalidPayload,
  observeRouteLeg,
  observeTurnAwareSearchRoute,
} from './calculationAudit.types';
export type {
  IMovementAuditCancellation,
  IMovementAuditCommittedEventObservation,
  IMovementAuditObservations,
  IMovementAuditPreviewObservation,
  IMovementAuditReservedObservation,
  IMovementAuditSearchObservation,
  IMovementAuditStepObservation,
  IMovementAuditStepTrace,
  IMovementAuditTotals,
  IMovementAuditValidationObservation,
  IMovementCalculationAudit,
  IMovementCalculationAuditInput,
  MovementAuditHandoff,
} from './calculationAudit.types';

export function auditMovementCalculation(
  input: IMovementCalculationAuditInput,
): IMovementCalculationAudit {
  const stages: ICalculationStage[] = [];
  const steps: IMovementAuditStepTrace[] = [];
  const context = input.context ?? {};
  const startsMove = input.startsMove ?? true;
  const isJump =
    input.movementType === 'jump' ||
    context.declaredMovementType === MovementType.Jump;

  const totals =
    input.path.length === 0
      ? auditEmptyPath(stages)
      : isJump
        ? auditJumpPath(input, stages)
        : auditGroundPath(input, stages, steps, context, startsMove);

  if (input.observations) {
    appendMovementHandoffStages(stages, {
      path: input.path,
      isJump,
      steps,
      totals,
      reservedProvided: input.reserved !== undefined,
      observations: input.observations,
    });
  }

  return finalizeMovementAudit(stages, steps, totals);
}
