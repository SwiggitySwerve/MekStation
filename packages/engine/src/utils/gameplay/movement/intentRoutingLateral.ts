import { getHeatMovementPenalty } from '@/constants/heat';
import {
  AXIAL_DIRECTION_DELTAS,
  MovementType,
  type Facing,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementRangeHex,
  type IUnitGameState,
  type StandUpMode,
} from '@/types/gameplay';
import { representedUnitMoveRefusal } from '@/utils/gameplay/unitImmobility';
import { itemAt } from '@/utils/indexed';

import type { IMovementProjectionRuleOptions } from './reachableProjectionTypes';
import type { UnitMovementType } from './types';

import { isInBounds } from '../hexGrid';
import { coordToKey, hexDistance } from '../hexMath';
import {
  pendingAltitudeControlMovementCost,
  withPendingAltitudeControlProjection,
} from './altitudeControlAccounting';
import {
  getMovementStepCostBreakdown,
  movementCostContextForStep,
  type IMovementCostContext,
} from './calculations';
import {
  pendingConversionMovementCost,
  withPendingConversionProjection,
} from './conversionAccounting';
import { resolveMovementCostContextForCapability } from './costContext';
import { pilotMovementFacts } from './costContext';
import {
  groundTurnRulesForUnit,
  type IGroundTurnRules,
} from './groundTurnRules';
import {
  calculateSingleForwardLateralShiftCost,
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
  resolveSingleForwardLateralShiftSurcharge,
} from './lateralShift';
import { movementModeForPath } from './mode';
import { calculateMovementHeat } from './modifiers';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import { mpSpentBeforeFall } from './movingOnAfterFall';
import { deriveHullDownExitProjection } from './reachableProjectionHelpers';
import { resolveStandingPostureAccounting } from './standaloneStandUp';
import { deriveStandUpProjection } from './standUpProjection';
import { isStuckMovementBlocked } from './stuckState';
import { getEnvironmentalMaxMP } from './validation';

interface ISingleStepForwardLateralLegParams {
  readonly grid: IHexGrid;
  readonly fromHex: IHexCoordinate;
  readonly fromFacing: Facing;
  readonly to: IHexCoordinate;
  readonly mode: MovementType;
  readonly unitMovementType: UnitMovementType;
  readonly capability: IMovementCapability;
  readonly turnRules: IGroundTurnRules | undefined;
  readonly startsMove: boolean;
  readonly startsAfterStanding: boolean;
  readonly effectiveContext: IMovementCostContext;
  readonly normalMpCost: number;
  readonly remainingMp: number;
}

/**
 * Route a single-step forward lateral shift leg when it is legal and strictly
 * cheaper than normal turning (e.g. Maneuvering Ace QuadMek `+0` surcharge
 * per MegaMek `48fcb2f64` `MovePath.java:271-292`, `SideStepStep.java:47-58`).
 */
export function tryRouteSingleStepForwardLateralLeg(
  params: ISingleStepForwardLateralLegParams,
): ILocomotionLeg | null {
  const {
    grid,
    fromHex,
    fromFacing,
    to,
    mode,
    unitMovementType,
    capability,
    turnRules,
    startsMove,
    startsAfterStanding,
    effectiveContext,
    normalMpCost,
    remainingMp,
  } = params;
  if (!startsMove || hexDistance(fromHex, to) !== 1) return null;

  const lateralSurcharge = resolveSingleForwardLateralShiftSurcharge({
    from: fromHex,
    to,
    fromFacing,
    toFacing: fromFacing,
    movementType: mode,
    path: [fromHex, to],
    movementCapability: capability,
    turnRules,
    startsAfterStanding,
    movementContext: effectiveContext,
  });
  if (lateralSurcharge === null) return null;

  const lateralCost = calculateSingleForwardLateralShiftCost(
    {
      grid,
      from: fromHex,
      to,
      movementType: unitMovementType,
      movementContext: movementCostContextForStep(effectiveContext, startsMove),
    },
    lateralSurcharge,
  );
  if (
    !Number.isFinite(lateralCost) ||
    lateralCost >= normalMpCost ||
    lateralCost > remainingMp
  ) {
    return null;
  }

  return {
    from: { hex: fromHex, facingChange: 0 },
    to: { hex: to, facingChange: 0 },
    path: [to],
    mpCost: lateralCost,
  };
}

export interface ISingleStepForwardLateralEnvelopeParams {
  readonly envelope: readonly IMovementRangeHex[];
  readonly unit: IUnitGameState;
  readonly mode: MovementType;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly standUpMode?: StandUpMode;
  readonly ruleOptions?: IMovementProjectionRuleOptions;
}

/**
 * Upgrade/include the two adjacent forward lateral hexes (front-left and
 * front-right) on a ground reachability envelope when a single-step forward
 * lateral shift (`resolveSingleForwardLateralShiftSurcharge`) is legal and
 * strictly cheaper than normal turning (MegaMek `48fcb2f64`
 * `MovePath.java:271-292`, `SideStepStep.java:47-58`).
 */
export function withSingleStepForwardLateralEnvelopeHexes(
  params: ISingleStepForwardLateralEnvelopeParams,
): readonly IMovementRangeHex[] {
  const { envelope, unit, mode, grid } = params;
  if (mode === MovementType.Jump || mode === MovementType.Stationary) {
    return envelope;
  }
  if (
    !canLeaveMovementHex(grid, unit.position, mode, unit.id) ||
    representedUnitMoveRefusal(unit) !== null ||
    isStuckMovementBlocked(unit, mode)
  ) {
    return envelope;
  }

  const capability =
    resolveMovementCapabilityWithUnitLegProfile(unit, params.capability) ??
    params.capability;
  const standUpMode = params.standUpMode ?? 'normal';
  const ruleOptions = params.ruleOptions ?? {};
  const maxBudget = getEnvironmentalMaxMP(
    capability,
    mode,
    getHeatMovementPenalty(unit.heat),
    ruleOptions.environmentalConditions,
  );
  if (maxBudget <= 0) return envelope;

  const { standingCost, startsAfterStanding } =
    resolveStandingPostureAccounting({
      unit,
      capability,
      movementType: mode,
      standUpMode,
      hasJustStood: ruleOptions.hasJustStood,
    });
  const pendingConversion = pendingConversionMovementCost(unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(unit);
  const reservedCost =
    standingCost +
    pendingConversion.mpCost +
    pendingAltitudeControl.mpCost +
    mpSpentBeforeFall(unit);
  const movementMode = movementModeForPath(mode, capability);
  const turnRules = groundTurnRulesForUnit(unit, capability);
  const baseCostContext = resolveMovementCostContextForCapability(
    mode,
    capability,
    undefined,
    {
      environmentalConditions: ruleOptions.environmentalConditions,
      optionalRules: ruleOptions.optionalRules,
      ...pilotMovementFacts(unit),
      lateralShiftUnit: lateralShiftUnitContextForUnit(unit, capability),
    },
  );
  const stepCostContext = movementCostContextForStep(baseCostContext, true);

  const byKey = new Map<string, number>();
  envelope.forEach((entry, index) => byKey.set(coordToKey(entry.hex), index));
  let updated: IMovementRangeHex[] | null = null;

  for (const offset of [1, 5] as const) {
    const delta = itemAt(AXIAL_DIRECTION_DELTAS, (unit.facing + offset) % 6);
    const neighbor: IHexCoordinate = {
      q: unit.position.q + delta.q,
      r: unit.position.r + delta.r,
    };
    if (!isInBounds(grid, neighbor)) continue;
    if (!canEndMovementAt(grid, neighbor, mode, unit.id)) continue;

    const key = coordToKey(neighbor);
    const existingIndex = byKey.get(key);
    const existing =
      existingIndex !== undefined ? envelope[existingIndex] : undefined;
    if (
      existing &&
      !existing.reachable &&
      existing.movementInvalidReason !== 'InsufficientMP'
    ) {
      continue;
    }

    const surcharge = resolveSingleForwardLateralShiftSurcharge({
      from: unit.position,
      to: neighbor,
      fromFacing: unit.facing,
      toFacing: unit.facing,
      movementType: mode,
      path: [unit.position, neighbor],
      movementCapability: capability,
      turnRules,
      startsAfterStanding,
      movementContext: baseCostContext,
    });
    if (surcharge === null) continue;

    const lateralStepCost = calculateSingleForwardLateralShiftCost(
      {
        grid,
        from: unit.position,
        to: neighbor,
        movementType: movementMode,
        movementContext: stepCostContext,
      },
      surcharge,
    );
    if (!Number.isFinite(lateralStepCost)) continue;

    const totalCost = lateralStepCost + reservedCost;
    if (totalCost > maxBudget) continue;
    if (existing?.reachable && totalCost >= existing.mpCost) continue;

    const breakdown = getMovementStepCostBreakdown(
      grid,
      neighbor,
      movementMode,
      unit.position,
      stepCostContext,
    );
    if (breakdown.blockedReason || !Number.isFinite(breakdown.mpCost)) {
      continue;
    }

    const standUpProjection = deriveStandUpProjection(
      unit,
      capability,
      standUpMode,
      ruleOptions,
    );
    const hullDownExitProjection = deriveHullDownExitProjection(
      unit,
      capability,
      mode,
    );
    const rangeHex = withPendingAltitudeControlProjection(
      withPendingConversionProjection(
        {
          hex: neighbor,
          mpCost: totalCost,
          terrainCost: breakdown.terrainCost,
          elevationDelta: breakdown.elevationDelta,
          elevationCost: breakdown.elevationCost,
          turningCost: surcharge > 0 ? surcharge : undefined,
          path: [unit.position, neighbor],
          heatGenerated: calculateMovementHeat(mode, 1, {
            movementMode: capability.movementMode,
            movementHeatProfile: capability.movementHeatProfile,
            partialWingJumpBonus: capability.partialWingJumpBonus,
          }),
          movementMode,
          reachable: true,
          movementType: mode,
          ...standUpProjection,
          ...hullDownExitProjection,
        },
        pendingConversion,
      ),
      pendingAltitudeControl,
    );

    if (!updated) updated = [...envelope];
    if (existingIndex !== undefined) {
      updated[existingIndex] = rangeHex;
    } else {
      byKey.set(key, updated.length);
      updated.push(rangeHex);
    }
  }

  return updated ?? envelope;
}
