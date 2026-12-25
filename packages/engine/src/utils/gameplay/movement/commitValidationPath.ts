import type {
  Facing,
  IEnvironmentalConditions,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { MovementType } from '@/types/gameplay';

import type {
  ILateralShiftUnitContext,
  IMovementCostContext,
} from './costContext';
import type { IGroundTurnRules } from './groundTurnRules';

import { hexDistance, hexEquals } from '../hexMath';
import { backwardCapability } from './backwardMove';
import {
  getMovementStepCostBreakdown,
  movementCostContextForCapability,
  movementCostContextForStep,
} from './calculations';
import { calculateGroundPathTurningMpCost } from './eventPath';
import { resolveSingleForwardLateralShiftSurcharge } from './lateralShift';
import { movementModeForPath } from './mode';
import {
  canEndMovementAt,
  canPassMovementHex,
  leavesMovementOrigin,
} from './movementAccess';
import { hexHasPavementRoadBonusSurface, roadBonusOn } from './roadBonus';

export type ISuppliedMovementPathValidation =
  | ISuppliedMovementPathAccepted
  | ISuppliedMovementPathRejected;

interface ISuppliedMovementPathAccepted {
  readonly valid: true;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}

interface ISuppliedMovementPathRejected {
  readonly valid: false;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}

export function directTerrainBlockedStep(input: {
  readonly grid: IHexGrid;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly standingCost?: number;
  readonly pendingConversionCost?: number;
  readonly pendingAltitudeControlCost?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[] | undefined;
  readonly pilotAbilities?: readonly string[];
  readonly animalMimicGait?: boolean;
  readonly environmentalSpecialty?: string;
  readonly vehicleTerrain?: IMovementCostContext['vehicleTerrain'];
}): { readonly blockedReason: string; readonly mpCost: number } | null {
  if (input.movementType === MovementType.Jump) return null;
  if (hexDistance(input.from, input.to) !== 1) return null;

  const movementMode = movementModeForPath(
    input.movementType,
    input.capability,
  );
  const costContext = movementCostContextForCapability(
    input.movementType,
    input.capability,
    {
      environmentalConditions: input.environmentalConditions,
      optionalRules: input.optionalRules,
      pilotAbilities: input.pilotAbilities,
      animalMimicGait: input.animalMimicGait,
      environmentalSpecialty: input.environmentalSpecialty,
      vehicleTerrain: input.vehicleTerrain,
    },
  );
  const step = getMovementStepCostBreakdown(
    input.grid,
    input.to,
    movementMode,
    input.from,
    movementCostContextForStep(costContext, true),
  );

  if (!step.blockedReason) return null;
  return {
    blockedReason: step.blockedReason,
    mpCost:
      step.mpCost +
      (input.standingCost ?? 0) +
      (input.pendingConversionCost ?? 0) +
      (input.pendingAltitudeControlCost ?? 0),
  };
}

export function validateSuppliedMovementPath(input: {
  readonly grid: IHexGrid;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly path: readonly IHexCoordinate[];
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  readonly startsAfterStanding: boolean;
  readonly turnRules: IGroundTurnRules;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly maxCost: number;
  readonly standingCost: number;
  readonly reservedCostLabel: string;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  /** Terrain-master abilities change entry MP, as in the projection. */
  readonly pilotAbilities?: readonly string[];
  readonly animalMimicGait?: boolean;
  readonly environmentalSpecialty?: string;
  readonly vehicleTerrain?: IMovementCostContext['vehicleTerrain'];
  /** Explicit typed unit/chassis facts for lateral shift legality. */
  readonly lateralShiftUnit?: ILateralShiftUnitContext;
  /** Path indexes entered backwards in a mixed move (`mixedMove.ts`). */
  readonly backwardHexes?: readonly number[];
}): ISuppliedMovementPathValidation {
  const first = input.path[0];
  const last = input.path[input.path.length - 1];
  if (!first || !last) {
    return {
      valid: false,
      reason: 'InvalidPath',
      details: 'Committed movement path is empty',
    };
  }

  if (!hexEquals(first, input.from) || !hexEquals(last, input.to)) {
    return {
      valid: false,
      reason: 'InvalidPath',
      details:
        'Committed movement path must start at the unit and end at the destination',
    };
  }

  if (
    input.grid.movementOccupancy?.sequencedTurns &&
    hexEquals(input.from, input.to) &&
    leavesMovementOrigin(input.from, input.to, input.path) &&
    !canEndMovementAt(input.grid, input.to, input.movementType)
  ) {
    return {
      valid: false,
      reason: 'DestinationOccupied',
      details: 'Destination hex is occupied',
    };
  }

  if (
    input.movementType === MovementType.Jump ||
    input.movementType === MovementType.Stationary
  ) {
    return {
      valid: true,
      reason: 'InvalidDestination',
      details: 'Movement path accepted',
    };
  }

  const movementMode = movementModeForPath(
    input.movementType,
    input.capability,
  );
  const costFacts = {
    environmentalConditions: input.environmentalConditions,
    optionalRules: input.optionalRules,
    pilotAbilities: input.pilotAbilities,
    animalMimicGait: input.animalMimicGait,
    environmentalSpecialty: input.environmentalSpecialty,
    vehicleTerrain: input.vehicleTerrain,
    lateralShiftUnit: input.lateralShiftUnit,
  };
  const costContext = movementCostContextForCapability(
    input.movementType,
    input.capability,
    costFacts,
  );
  const backwardHexes = new Set(input.backwardHexes);
  const backwardContext = movementCostContextForCapability(
    input.movementType,
    backwardCapability(input.capability, input.optionalRules),
    costFacts,
  );
  const pavementRoadBonusMP = roadBonusOn(
    input.grid,
    [first],
    movementMode,
    costContext,
  );
  let isPavementRoadBonusPath = pavementRoadBonusMP > 0;
  let totalCost = input.standingCost;
  if (totalCost > input.maxCost) {
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Unit needs ${input.standingCost} MP for ${input.reservedCostLabel}, but only ${input.maxCost} MP is available`,
      mpCost: totalCost,
    };
  }

  let previous = first;
  for (const [offset, current] of input.path.slice(1).entries()) {
    const i = offset + 1;
    if (hexDistance(previous, current) !== 1) {
      return {
        valid: false,
        reason: 'InvalidPath',
        details: 'Committed ground movement path contains a non-adjacent step',
        mpCost: totalCost,
      };
    }

    if (
      i < input.path.length - 1 &&
      !canPassMovementHex(input.grid, current, input.movementType)
    ) {
      return {
        valid: false,
        reason: 'DestinationOccupied',
        details: `Committed movement path passes through occupied hex (${current.q}, ${current.r})`,
        mpCost: totalCost,
      };
    }

    if (
      isPavementRoadBonusPath &&
      !hexHasPavementRoadBonusSurface(input.grid, current, movementMode)
    ) {
      isPavementRoadBonusPath = false;
    }

    const step = getMovementStepCostBreakdown(
      input.grid,
      current,
      movementMode,
      previous,
      movementCostContextForStep(
        backwardHexes.has(i) ? backwardContext : costContext,
        i === 1,
      ),
    );
    if (step.blockedReason || !Number.isFinite(step.mpCost)) {
      return {
        valid: false,
        reason: 'TerrainBlocked',
        details:
          step.blockedReason ??
          `Committed movement path cannot enter (${current.q}, ${current.r})`,
        mpCost: totalCost,
      };
    }

    previous = current;
    totalCost += step.mpCost;
    const maxAllowedCost =
      input.maxCost + (isPavementRoadBonusPath ? pavementRoadBonusMP : 0);
    if (totalCost > maxAllowedCost) {
      const details =
        input.standingCost > 0
          ? `Committed movement path costs ${totalCost} MP including ${input.reservedCostLabel}, but only ${maxAllowedCost} MP is available`
          : `Committed movement path costs ${totalCost} MP, but only ${maxAllowedCost} MP is available`;
      return {
        valid: false,
        reason: 'InsufficientMP',
        details,
        mpCost: totalCost,
      };
    }
  }

  const lateralSurcharge = backwardHexes.size
    ? null
    : resolveSingleForwardLateralShiftSurcharge({
        from: input.from,
        to: input.to,
        fromFacing: input.fromFacing,
        toFacing: input.toFacing,
        movementType: input.movementType,
        path: input.path,
        movementCapability: input.capability,
        turnRules: input.turnRules,
        startsAfterStanding: input.startsAfterStanding,
        movementContext: costContext,
      });
  const turningCost =
    lateralSurcharge ??
    calculateGroundPathTurningMpCost({
      path: input.path,
      fromFacing: input.fromFacing,
      toFacing: input.toFacing,
      startsAfterStanding: input.startsAfterStanding,
      turnRules: input.turnRules,
      backwardHexes: input.backwardHexes,
    });
  totalCost += turningCost;
  const maxAllowedCost =
    input.maxCost + (isPavementRoadBonusPath ? pavementRoadBonusMP : 0);
  if (totalCost > maxAllowedCost) {
    const reserved =
      input.standingCost > 0 ? ` including ${input.reservedCostLabel}` : '';
    const surchargeLabel =
      lateralSurcharge !== null
        ? `lateral shift +${lateralSurcharge}`
        : `turning +${turningCost}`;
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Committed movement path costs ${totalCost} MP including ${surchargeLabel}${reserved}, but only ${maxAllowedCost} MP is available`,
      mpCost: totalCost,
    };
  }

  return {
    valid: true,
    reason: 'InvalidDestination',
    details: 'Movement path accepted',
    mpCost: totalCost,
  };
}
