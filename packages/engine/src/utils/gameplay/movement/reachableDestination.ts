import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';
import type { IMovementCapability, IMovementRangeHex } from '@/types/gameplay';
import type { IUnitGameState, MovementTravelMode } from '@/types/gameplay';
import type { StandUpMode } from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';

import type { IPendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import type { IMovementCostContext } from './calculations';
import type { IPendingConversionMovementCost } from './conversionAccounting';
import type { GroundSearchCache } from './groundSearchCache';
import type { IGroundTurnRules } from './groundTurnRules';
import type {
  HullDownExitProjection,
  IMovementProjectionRuleOptions,
  ReservedProjectionApplier,
  StandUpProjection,
} from './reachableProjectionTypes';

import {
  pendingAltitudeControlMovementCost,
  withPendingAltitudeControlProjection,
} from './altitudeControlAccounting';
import {
  getPavementRoadBonusMP,
  movementCostContextForCapability,
} from './calculations';
import {
  pendingConversionMovementCost,
  withPendingConversionProjection,
} from './conversionAccounting';
import { pilotMovementFacts } from './costContext';
import { getsUpForOrder, standUpHeatCost } from './declaredHeat';
import { groundTurnRulesForUnit } from './groundTurnRules';
import { movementModeForPath, movementModeForRange } from './mode';
import { calculateMovementHeat } from './modifiers';
import { cutShortMoveLabel, mpSpentBeforeFall } from './movingOnAfterFall';
import { deriveGroundRangeHex } from './reachableGround';
import { deriveJumpRangeHex } from './reachableJump';
import { derivePrePathBlockedRangeHex } from './reachablePrePath';
import {
  deriveHullDownExitProjection,
  formatReservedMovementAfterLabel,
  formatReservedMovementCostReason,
  formatReservedMovementNoun,
} from './reachableProjectionHelpers';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { resolveStandingPostureAccounting } from './standaloneStandUp';
import { deriveStandUpProjection } from './standUpProjection';
import { getEnvironmentalMaxMP } from './validation';

type DeriveMovementRangeHexForDestinationArgs = readonly [
  unit: IUnitGameState,
  mpType: MovementType,
  grid: IHexGrid,
  capability: IMovementCapability,
  hex: IHexCoordinate,
  standUpMode?: StandUpMode,
  ruleOptions?: IMovementProjectionRuleOptions,
];

interface IDestinationProjectionContext {
  readonly unit: IUnitGameState;
  readonly mpType: MovementType;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly hex: IHexCoordinate;
  readonly origin: IHexCoordinate;
  readonly dist: number;
  readonly mp: number;
  readonly pathBudget: number;
  readonly maxPathCost: number;
  readonly heatGenerated: number;
  readonly movementMode: MovementTravelMode;
  readonly costContext: IMovementCostContext;
  readonly turnRules: IGroundTurnRules;
  readonly startsAfterStanding: boolean;
  readonly stoodEarlierInPhase: boolean;
  readonly reservedCost: number;
  readonly reservedCostReason: string;
  readonly reservedAfterLabel: string;
  readonly reservedNoun: string;
  readonly pendingConversion: IPendingConversionMovementCost;
  readonly pendingAltitudeControl: IPendingAltitudeControlMovementCost;
  readonly standUpProjection: StandUpProjection;
  readonly hullDownExitProjection: HullDownExitProjection;
  readonly ruleOptions: IMovementProjectionRuleOptions;
  readonly withReservedProjection: ReservedProjectionApplier;
}

export function deriveMovementRangeHexForDestination(
  ...args: DeriveMovementRangeHexForDestinationArgs
): IMovementRangeHex | null {
  const [unit, movementType] = args;
  const projected = projectMovementRangeHexForDestination(args);
  return projected && withStandUpHeat(unit, movementType, projected);
}

/**
 * A hex as a screen shows it: a prone or hull-down unit first gets up, and
 * that heat is counted apart from the move's own.
 */
export function withStandUpHeat(
  unit: IUnitGameState,
  movementType: MovementType,
  projected: IMovementRangeHex,
): IMovementRangeHex {
  return projected.heatGenerated && getsUpForOrder(unit, movementType)
    ? {
        ...projected,
        heatGenerated: projected.heatGenerated + standUpHeatCost(unit),
      }
    : projected;
}

/**
 * `deriveMovementRangeHexForDestination` for one candidate of a whole-overlay
 * projection, sharing that projection's ground searches.
 */
export function projectMovementRangeHexForDestination(
  args: DeriveMovementRangeHexForDestinationArgs,
  groundSearches?: GroundSearchCache,
): IMovementRangeHex | null {
  const [unit, mpType, grid, initialCapability, hex] = args;
  const standUpMode = args[5] ?? 'normal';
  const ruleOptions = args[6] ?? {};
  const capability =
    resolveRuntimeMovementCapability(unit, initialCapability) ??
    initialCapability;

  if (mpType === MovementType.Stationary) return null;
  if (hexEquals(hex, unit.position) && !unit.hullDown) return null;

  const context = buildDestinationProjectionContext({
    unit,
    mpType,
    grid,
    capability,
    hex,
    standUpMode,
    ruleOptions,
  });
  const prePathProjection = derivePrePathBlockedRangeHex(context);
  if (prePathProjection) return prePathProjection;

  if (mpType === MovementType.Jump) {
    return deriveJumpRangeHex(context);
  }

  return deriveGroundRangeHex({ ...context, groundSearches });
}

function buildDestinationProjectionContext(input: {
  readonly unit: IUnitGameState;
  readonly mpType: MovementType;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly hex: IHexCoordinate;
  readonly standUpMode: StandUpMode;
  readonly ruleOptions: IMovementProjectionRuleOptions;
}): IDestinationProjectionContext {
  const origin = input.unit.position;
  const dist = hexDistance(origin, input.hex);
  const mp = getEnvironmentalMaxMP(
    input.capability,
    input.mpType,
    getHeatMovementPenalty(input.unit.heat),
    input.ruleOptions.environmentalConditions,
  );
  const heatGenerated = calculateMovementHeat(input.mpType, dist, {
    movementMode: input.capability.movementMode,
    movementHeatProfile: input.capability.movementHeatProfile,
    partialWingJumpBonus: input.capability.partialWingJumpBonus,
    atmosphere: input.ruleOptions.environmentalConditions?.atmosphere,
  });
  const movementMode = destinationMovementMode(input.mpType, input.capability);
  const costContext = movementCostContextForCapability(
    input.mpType,
    input.capability,
    {
      environmentalConditions: input.ruleOptions.environmentalConditions,
      optionalRules: input.ruleOptions.optionalRules,
      ...pilotMovementFacts(input.unit),
    },
  );
  const { standingCost, startsAfterStanding, stoodEarlierInPhase } =
    resolveStandingPostureAccounting({
      unit: input.unit,
      capability: input.capability,
      movementType: input.mpType,
      standUpMode: input.standUpMode,
      hasJustStood: input.ruleOptions.hasJustStood,
    });
  const pendingConversion = pendingConversionMovementCost(input.unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(input.unit);
  const mpSpentBefore = mpSpentBeforeFall(input.unit);
  const cutShortMove = cutShortMoveLabel(input.unit);
  const reservedCost =
    standingCost +
    pendingConversion.mpCost +
    pendingAltitudeControl.mpCost +
    mpSpentBefore;
  const pathBudget = mp - reservedCost;
  const maxPathCost =
    input.mpType === MovementType.Jump
      ? pathBudget
      : pathBudget + getPavementRoadBonusMP(movementMode, costContext);
  const postureLabels = destinationPostureLabels(input.unit);

  return {
    ...input,
    origin,
    dist,
    mp,
    pathBudget,
    maxPathCost,
    heatGenerated,
    movementMode,
    costContext,
    turnRules: groundTurnRulesForUnit(input.unit, input.capability),
    startsAfterStanding,
    stoodEarlierInPhase,
    reservedCost,
    reservedCostReason: formatReservedMovementCostReason(
      cutShortMove,
      mpSpentBefore,
      standingCost,
      pendingConversion,
      pendingAltitudeControl,
      postureLabels.action,
    ),
    reservedAfterLabel: formatReservedMovementAfterLabel(
      cutShortMove,
      standingCost,
      pendingConversion,
      pendingAltitudeControl,
      postureLabels.afterLabel,
    ),
    reservedNoun: formatReservedMovementNoun(
      cutShortMove,
      standingCost,
      pendingConversion,
      pendingAltitudeControl,
      postureLabels.noun,
    ),
    pendingConversion,
    pendingAltitudeControl,
    standUpProjection: deriveStandUpProjection(
      input.unit,
      input.capability,
      input.standUpMode,
      input.ruleOptions,
    ),
    hullDownExitProjection: deriveHullDownExitProjection(
      input.unit,
      input.capability,
      input.mpType,
    ),
    withReservedProjection: reservedProjectionApplier(
      pendingConversion,
      pendingAltitudeControl,
    ),
  };
}

function destinationMovementMode(
  mpType: MovementType,
  capability: IMovementCapability,
): MovementTravelMode {
  return mpType === MovementType.Jump
    ? movementModeForRange(mpType, capability)
    : movementModeForPath(mpType, capability);
}

function destinationPostureLabels(unit: IUnitGameState): {
  readonly action: string;
  readonly afterLabel: string;
  readonly noun: string;
} {
  return unit.hullDown && !unit.prone
    ? {
        action: 'exit hull-down',
        afterLabel: 'exit hull-down',
        noun: 'hull-down exit',
      }
    : {
        action: 'stand',
        afterLabel: 'standing',
        noun: 'stand-up',
      };
}

function reservedProjectionApplier(
  pendingConversion: IPendingConversionMovementCost,
  pendingAltitudeControl: IPendingAltitudeControlMovementCost,
): ReservedProjectionApplier {
  return (movementHex) =>
    withPendingAltitudeControlProjection(
      withPendingConversionProjection(movementHex, pendingConversion),
      pendingAltitudeControl,
    );
}
