import type {
  IEnvironmentalConditions,
  IMovementCapability,
  IUnitGameState,
  StandUpMode,
  IHexCoordinate,
  Facing,
} from '@/types/gameplay';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { representedUnitImmobileReason } from '@/utils/gameplay/unitImmobility';

import {
  hasPendingAltitudeControlMovementCost,
  pendingAltitudeControlMovementCost,
  type IPendingAltitudeControlMovementCost,
} from './altitudeControlAccounting';
import {
  hasPendingConversionMovementCost,
  pendingConversionMovementCost,
  type IPendingConversionMovementCost,
} from './conversionAccounting';
import { movementDeclarationLockInvalidState } from './declarationEligibility';
import { resolveMovementCapabilityWithUnitLegProfile } from './lateralShift';
import { mpSpentBeforeFall, movingOnRefusal } from './movingOnAfterFall';
import { resolveStandingPostureAccounting } from './standaloneStandUp';
import { isStuckMovementBlocked } from './stuckState';
import { getEnvironmentalMaxMP } from './validation';

export interface ICommittedMovementContext {
  readonly movementCapability: IMovementCapability;
  readonly maxCost: number;
  readonly standUpMode: StandUpMode;
  readonly standingCost: number;
  readonly startsAfterStanding: boolean;
  readonly stoodEarlierInPhase: boolean;
  readonly pendingConversion: IPendingConversionMovementCost;
  readonly pendingAltitudeControl: IPendingAltitudeControlMovementCost;
  readonly reservedCost: number;
  readonly reservedCostLabel: string;
}

type CommitReadinessFailure = {
  readonly valid: false;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
};

export function validateCommitReadiness(input: {
  readonly unit: IUnitGameState;
  readonly movementType: MovementType;
  readonly standUpMode?: StandUpMode;
  readonly to?: IHexCoordinate;
  readonly facing?: Facing;
}): CommitReadinessFailure | null {
  const alreadyMoved = movementDeclarationLockInvalidState(
    input.unit.lockState,
  );
  if (alreadyMoved) {
    return {
      valid: false,
      reason: alreadyMoved.reason,
      details: alreadyMoved.details,
      mpCost: 0,
      heatGenerated: 0,
    };
  }

  // Checked before the reachability projection, which commit treats as the
  // canonical authority: a stuck unit may only make an eligible jump.
  const movingOn = movingOnRefusal(
    input.unit,
    input.movementType,
    input.standUpMode,
    input,
  );
  if (movingOn) {
    return {
      valid: false,
      reason: 'InvalidDestination',
      details: movingOn,
      mpCost: 0,
      heatGenerated: 0,
    };
  }

  const immobileReason =
    representedUnitImmobileReason(input.unit) ??
    (isStuckMovementBlocked(input.unit, input.movementType)
      ? 'Unit is stuck'
      : null);
  if (!immobileReason) return null;
  return {
    valid: false,
    reason: 'UnitImmobile',
    details: immobileReason,
    mpCost: 0,
    heatGenerated: 0,
  };
}

export function buildCommittedMovementContext(input: {
  readonly unit: IUnitGameState;
  readonly capability?: IMovementCapability | null;
  readonly movementType: MovementType;
  readonly standUpMode?: StandUpMode;
  readonly hasJustStood?: boolean;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): ICommittedMovementContext | null {
  if (!input.capability) return null;

  const movementCapability =
    resolveMovementCapabilityWithUnitLegProfile(input.unit, input.capability) ??
    input.capability;
  const standUpMode = input.standUpMode ?? 'normal';
  const { standingCost, startsAfterStanding, stoodEarlierInPhase } =
    resolveStandingPostureAccounting({
      unit: input.unit,
      capability: movementCapability,
      movementType: input.movementType,
      standUpMode,
      hasJustStood: input.hasJustStood,
    });
  const pendingConversion = pendingConversionMovementCost(input.unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(input.unit);
  const reservedCost =
    standingCost +
    pendingConversion.mpCost +
    pendingAltitudeControl.mpCost +
    mpSpentBeforeFall(input.unit);

  return {
    movementCapability,
    maxCost: getEnvironmentalMaxMP(
      movementCapability,
      input.movementType,
      getHeatMovementPenalty(input.unit.heat),
      input.environmentalConditions,
    ),
    standUpMode,
    standingCost,
    startsAfterStanding,
    stoodEarlierInPhase,
    pendingConversion,
    pendingAltitudeControl,
    reservedCost,
    reservedCostLabel: movementReservedCostLabel(
      mpSpentBeforeFall(input.unit),
      input.unit.combatState?.kind === 'vehicle' ? 'sideslip' : 'fall',
      standingCost,
      pendingConversion,
      pendingAltitudeControl,
    ),
  };
}

/**
 * Reserved MP that applies when validating/planning a committed movement
 * declaration. Stationary moves never pay posture/conversion reserves, and
 * Jump moves never apply prone stand-up cost.
 */
export function committedMovementPlanReservedCost(
  input: {
    readonly unit: IUnitGameState;
    readonly movementType: MovementType;
  },
  context: ICommittedMovementContext,
): number {
  if (input.movementType === MovementType.Stationary) {
    return 0;
  }
  if (input.movementType === MovementType.Jump && input.unit.prone) {
    return (
      context.pendingConversion.mpCost + context.pendingAltitudeControl.mpCost
    );
  }
  return context.reservedCost;
}

export interface IMovementDeclaredReserveOptions {
  readonly conversionStepCount?: number;
  readonly conversionMpCost?: number;
  readonly altitudeControlStepCount?: number;
  readonly altitudeControlMpCost?: number;
}

/**
 * Single owner for projecting pending conversion and altitude-control reserves
 * onto `MovementDeclared` event options/payloads. Omits all keys when no
 * reserve is pending so ordinary moves remain byte-identical.
 */
export function committedMovementDeclaredReserveOptions(
  context: Pick<
    ICommittedMovementContext,
    'pendingConversion' | 'pendingAltitudeControl'
  >,
): IMovementDeclaredReserveOptions {
  const hasConversion = hasPendingConversionMovementCost(
    context.pendingConversion,
  );
  const hasAltitudeControl = hasPendingAltitudeControlMovementCost(
    context.pendingAltitudeControl,
  );
  return {
    ...(hasConversion
      ? {
          conversionStepCount:
            context.pendingConversion.stepCount > 0
              ? context.pendingConversion.stepCount
              : 1,
          conversionMpCost: context.pendingConversion.mpCost,
        }
      : {}),
    ...(hasAltitudeControl
      ? {
          altitudeControlStepCount:
            context.pendingAltitudeControl.stepCount > 0
              ? context.pendingAltitudeControl.stepCount
              : 1,
          altitudeControlMpCost: context.pendingAltitudeControl.mpCost,
        }
      : {}),
  };
}

function movementReservedCostLabel(
  spentBeforeFall: number,
  cutShortBy: 'fall' | 'sideslip',
  standingCost: number,
  pendingConversion: IPendingConversionMovementCost,
  pendingAltitudeControl: IPendingAltitudeControlMovementCost,
): string {
  const parts: string[] = [];
  if (spentBeforeFall > 0) parts.push(`the move before the ${cutShortBy}`);
  if (standingCost > 0) parts.push('stand-up');
  if (pendingConversion.stepCount > 0 || pendingConversion.mpCost > 0) {
    parts.push('conversion');
  }
  if (
    pendingAltitudeControl.stepCount > 0 ||
    pendingAltitudeControl.mpCost > 0
  ) {
    parts.push('altitude control');
  }
  return parts.join(' and ');
}
