/**
 * Types and pure observation adapters for the read-only movement calculation
 * audit. Every field represents an actual observed value — never a guessed
 * argument.
 */
import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  ILocomotionLeg,
  IMovementCapability,
  IMovementDeclaredPayload,
  IMovementInvalidPayload,
  IMovementRangeHex,
} from '@/types/gameplay';
import type {
  ICalculationStage,
  ICalculationSummary,
} from '@/utils/validation/calculationAudit';

import type {
  IMovementCostContext,
  IMovementStepCostBreakdown,
} from './calculations';
import type { CommittedMovementValidationResult } from './commitValidation';
import type { IGroundTurnRules } from './groundTurnRules';
import type { TurnAwareGroundSearch } from './turnAwareGroundSearch';
import type { UnitMovementType } from './types';

export type MovementAuditHandoff =
  | 'step'
  | 'path'
  | 'search'
  | 'reachable'
  | 'preview'
  | 'validation'
  | 'commit_validation'
  | 'committed';

export interface IMovementAuditReservedObservation {
  readonly standing?: number | null;
  readonly conversion?: number | null;
  readonly altitudeControl?: number | null;
  readonly total?: number | null;
  readonly reason?: string;
}

export interface IMovementAuditStepObservation {
  readonly baseCost?: number | null;
  readonly terrainCost?: number | null;
  readonly elevationCost?: number | null;
  readonly mpCost?: number | null;
  readonly turningCost?: number | null;
  readonly reason?: string;
}

export interface IMovementAuditSearchObservation {
  readonly path?: readonly IHexCoordinate[];
  readonly mpCost?: number | null;
  /** True when the search priced the turn to the declared final facing. */
  readonly includesFinalFacing: boolean;
  /** True when the search MP includes reserved posture/conversion/altitude MP. */
  readonly includesReserved: boolean;
  readonly supported?: boolean;
  readonly reason?: string;
}

export interface IMovementAuditPreviewObservation {
  readonly mpCost?: number | null;
  readonly path?: readonly IHexCoordinate[];
  readonly turningCost?: number | null;
  /** True when the preview MP includes the declared final facing turn. */
  readonly includesFinalFacing: boolean;
  /** True when the preview MP includes reserved posture/conversion/altitude MP. */
  readonly includesReserved: boolean;
  /** True when `path` excludes the starting anchor hex (e.g. `ILocomotionLeg.path`). */
  readonly pathExcludesStart?: boolean;
  readonly supported?: boolean;
  readonly reason?: string;
}

export interface IMovementAuditValidationObservation {
  readonly valid: boolean;
  readonly mpCost?: number | null;
  readonly path?: readonly IHexCoordinate[];
  readonly error?: string;
  /** Direct observation from `calculateGroundPathMpCost` (`validation.ts`). */
  readonly groundPathMpCost?: number | null;
  readonly supported?: boolean;
  readonly reason?: string;
}

export interface IMovementAuditCommittedEventObservation {
  readonly mpUsed?: number | null;
  readonly path?: readonly IHexCoordinate[];
  readonly hexesMoved?: number | null;
  readonly turningMpCost?: number | null;
  readonly valid?: boolean;
  readonly reason?: string;
}

export interface IMovementAuditObservations {
  /** External per-step observations aligned 1-to-1 with `path.slice(1)`. */
  readonly steps?: readonly (
    | IMovementAuditStepObservation
    | null
    | undefined
  )[];
  /** Observed search route (e.g. `TurnAwareGroundSearch.routeTo`). Pass `null` when null was returned. */
  readonly search?: IMovementAuditSearchObservation | null;
  /** Observed reachable projection (`IMovementRangeHex`). Pass `null` when null was returned. */
  readonly reachable?: IMovementRangeHex | null;
  /** Observed preview / intent routing result (`routeLeg`, hover preview, ledger). Pass `null` when unavailable. */
  readonly preview?: IMovementAuditPreviewObservation | null;
  /** Observed validation / planning result (`validateMovement` / `planMovement`). */
  readonly validation?: IMovementAuditValidationObservation | null;
  /** Observed commit validation result (`validateCommittedMovement`). */
  readonly commitValidation?: CommittedMovementValidationResult | null;
  /** Observed committed movement event (`MovementDeclared` / `MovementInvalid`). */
  readonly committed?: IMovementAuditCommittedEventObservation | null;
}

export interface IMovementCalculationAuditInput {
  readonly grid: IHexGrid;
  readonly path: readonly IHexCoordinate[];
  readonly movementType: UnitMovementType;
  readonly context?: IMovementCostContext;
  /** Optional observed movement capability for chassis/motive legality (e.g. lateral shift, free turns). */
  readonly capability?: IMovementCapability;
  /** Matches `calculatePathMovementCost`'s `startsMove`; defaults to true. */
  readonly startsMove?: boolean;
  /** Observed starting facing. Omit or pass `null` when unobserved — never guessed. */
  readonly fromFacing?: Facing | null;
  /** Observed declared final facing. Omit for arrival-only audit; pass `null` when required but unobserved. */
  readonly toFacing?: Facing | null;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  /** Observed reserved MP (standing / hull-down exit / conversion / altitude). Pass `null` when unobserved. */
  readonly reserved?: number | IMovementAuditReservedObservation | null;
  readonly observations?: IMovementAuditObservations;
}

export interface IMovementAuditStepTrace {
  readonly stepIndex: number;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly isFirstStep: boolean;
  readonly breakdown: IMovementStepCostBreakdown;
  readonly requiredFacing: Facing | null;
  readonly turnMp: number | null;
  readonly lateralSurchargeMp?: number;
  readonly stepTotalMp: number | null;
}

export interface IMovementAuditTotals {
  readonly hexes: number;
  readonly entryMp: number | null;
  readonly arrivalTurningMp: number | null;
  readonly finalFacingTurningMp: number | null;
  readonly totalTurningMp: number | null;
  readonly lateralSurchargeMp?: number;
  readonly reservedMp: number | null;
  readonly arrivalTotalMp: number | null;
  readonly totalMp: number | null;
}

export interface IMovementAuditCancellation {
  readonly aggregateStageId: string;
  readonly earliestStageId: string;
  readonly stageIds: readonly string[];
  readonly netDelta: number;
  readonly grossDelta: number;
}

export interface IMovementCalculationAudit {
  readonly stages: readonly ICalculationStage[];
  readonly summary: ICalculationSummary;
  readonly steps: readonly IMovementAuditStepTrace[];
  readonly totals: IMovementAuditTotals;
  readonly earliestFinding: ICalculationStage | null;
  readonly earliestHandoff: MovementAuditHandoff | null;
  readonly cancellations: readonly IMovementAuditCancellation[];
  readonly unsupportedOrMissingStages: readonly ICalculationStage[];
}

export function observeTurnAwareSearchRoute(
  route: ReturnType<TurnAwareGroundSearch['routeTo']>,
  options: {
    readonly includesFinalFacing: boolean;
    readonly includesReserved?: boolean;
    readonly reason?: string;
  },
): IMovementAuditSearchObservation | null {
  if (!route) return null;
  return {
    path: route.path,
    mpCost: route.mpCost,
    includesFinalFacing: options.includesFinalFacing,
    includesReserved: options.includesReserved ?? false,
    ...(options.reason ? { reason: options.reason } : {}),
  };
}

export function observeRouteLeg(
  leg: ILocomotionLeg | null,
  reason?: string,
): IMovementAuditPreviewObservation | null {
  if (!leg) return null;
  return {
    mpCost: leg.mpCost,
    path: leg.path,
    includesFinalFacing: false,
    includesReserved: false,
    pathExcludesStart: true,
    ...(reason ? { reason } : {}),
  };
}

export function observeMovementDeclaredPayload(
  payload: IMovementDeclaredPayload | null,
  reason?: string,
): IMovementAuditCommittedEventObservation | null {
  if (!payload) return null;
  return {
    valid: true,
    mpUsed: payload.mpUsed,
    ...(payload.path !== undefined ? { path: payload.path } : {}),
    ...(payload.hexesMoved !== undefined
      ? { hexesMoved: payload.hexesMoved }
      : {}),
    ...(payload.turningMpCost !== undefined
      ? { turningMpCost: payload.turningMpCost }
      : {}),
    ...(reason ? { reason } : {}),
  };
}

export function observeMovementInvalidPayload(
  payload: IMovementInvalidPayload,
): IMovementAuditCommittedEventObservation {
  return {
    valid: false,
    mpUsed: payload.mpCost ?? null,
    reason: payload.details ?? payload.reason,
  };
}
