import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementRangeHex,
  IUnitGameState,
  StandUpMode,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { hexesInRange } from '@/utils/gameplay/hexMath';

import type { IMovementProjectionRuleOptions } from './reachableProjectionTypes';

import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import {
  getMaxMP,
  getPavementRoadBonusMP,
  movementCostContextForCapability,
} from './calculations';
import { pendingConversionMovementCost } from './conversionAccounting';
import { pilotMovementFacts } from './costContext';
import { GroundSearchCache } from './groundSearchCache';
import { movementModeForRange } from './mode';
import { mpSpentBeforeFall, movingOnRefusal } from './movingOnAfterFall';
import { compareRangeHexes } from './rangeHexProjection';
import {
  projectMovementRangeHexForDestination,
  withStandUpHeat,
} from './reachableDestination';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { resolveStandingPostureAccounting } from './standaloneStandUp';
import { getEnvironmentalMaxMP } from './validation';

export function deriveReachableHexes(
  unit: IUnitGameState,
  mpType: MovementType,
  grid: IHexGrid,
  capability: IMovementCapability,
  standUpMode: StandUpMode = 'normal',
  ruleOptions: IMovementProjectionRuleOptions = {},
): readonly IMovementRangeHex[] {
  const resolvedCapability =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;

  if (
    mpType === MovementType.Stationary ||
    movingOnRefusal(unit, mpType) ||
    // No sprint after a separate stand (`sprintBlockedReason`).
    (mpType === MovementType.Sprint && ruleOptions.hasJustStood && !unit.prone)
  ) {
    return [];
  }

  const mp = getMaxMP(
    resolvedCapability,
    mpType,
    getHeatMovementPenalty(unit.heat),
  );
  if (mp <= 0) return [];

  const environmentalMp = getEnvironmentalMaxMP(
    resolvedCapability,
    mpType,
    getHeatMovementPenalty(unit.heat),
    ruleOptions.environmentalConditions,
  );
  const candidates = hexesInRange(
    unit.position,
    reachableCandidateRange({
      unit,
      mpType,
      capability: resolvedCapability,
      standUpMode,
      ruleOptions,
      mp: Math.max(mp, environmentalMp),
    }),
  );
  const results: IMovementRangeHex[] = [];
  const groundSearches = new GroundSearchCache(grid);
  const projectCandidate = (hex: IHexCoordinate): IMovementRangeHex | null =>
    projectMovementRangeHexForDestination(
      [unit, mpType, grid, resolvedCapability, hex, standUpMode, ruleOptions],
      groundSearches,
    );

  for (const hex of candidates) {
    const projection = projectCandidate(hex);
    if (projection) results.push(withStandUpHeat(unit, mpType, projection));
  }

  results.sort(compareRangeHexes);
  return results;
}

function reachableCandidateRange(input: {
  readonly unit: IUnitGameState;
  readonly mpType: MovementType;
  readonly capability: IMovementCapability;
  readonly standUpMode: StandUpMode;
  readonly ruleOptions: IMovementProjectionRuleOptions;
  readonly mp: number;
}): number {
  const projectionMovementMode = movementModeForRange(
    input.mpType,
    input.capability,
  );
  const projectionCostContext = movementCostContextForCapability(
    input.mpType,
    input.capability,
    {
      environmentalConditions: input.ruleOptions.environmentalConditions,
      optionalRules: input.ruleOptions.optionalRules,
      ...pilotMovementFacts(input.unit),
    },
  );
  const { standingCost } = resolveStandingPostureAccounting({
    unit: input.unit,
    capability: input.capability,
    movementType: input.mpType,
    standUpMode: input.standUpMode,
    hasJustStood: input.ruleOptions.hasJustStood,
  });
  const pendingConversion = pendingConversionMovementCost(input.unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(input.unit);
  const reservedCost =
    standingCost +
    pendingConversion.mpCost +
    pendingAltitudeControl.mpCost +
    mpSpentBeforeFall(input.unit);
  const pathBudget = Math.max(0, input.mp - reservedCost);

  return input.mpType === MovementType.Jump
    ? input.mp
    : pathBudget +
        getPavementRoadBonusMP(projectionMovementMode, projectionCostContext);
}
