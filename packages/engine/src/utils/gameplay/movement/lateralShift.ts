import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
  MovementMotiveMode,
} from '@/types/gameplay';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import type { UnitMovementType } from './types';

import { isLegLocation } from '../hitLocation';
import { getHexMovementCost } from './calculations';
import {
  hasPendingConversionMovementCost,
  pendingConversionMovementCost,
} from './conversionAccounting';
import {
  type ILateralShiftUnitContext,
  type IMovementCostContext,
} from './costContext';
import { turnRunMpCost } from './groundTurnPricing';
import {
  resolveGroundTurnRules,
  type IGroundTurnRules,
} from './groundTurnRules';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { normalizedConversionMode } from './runtimeConversionMode';

export interface IDeclaredConversionEvidence {
  readonly conversionStepCount?: number;
  readonly conversionMpCost?: number;
}

export type LateralShiftDirection = 'left' | 'right';
export type LateralShiftSurcharge = 0 | 1;

export interface ILateralShiftEligibilityInput {
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly fromFacing: Facing;
  readonly toFacing: Facing;
  readonly movementType: MovementType;
  readonly path?: readonly IHexCoordinate[];
  readonly movementCapability?: IMovementCapability;
  readonly turnRules?: IGroundTurnRules;
  readonly startsAfterStanding?: boolean;
  readonly movementContext?: IMovementCostContext;
}

/**
 * Represented ground/swim motive modes that belong to BattleMechs.
 * Every other `MovementMotiveMode` (`tracked`, `wheeled`, `hover`, `vtol`,
 * `naval`, `hydrofoil`, `submarine`, `umu`, `wige`, `rail`, `maglev`) is
 * either non-Mek or a deferred vehicle/VTOL/hover/LAM-non-Mek maneuver.
 */
const MEK_LATERAL_MOTIVE_MODES: ReadonlySet<MovementMotiveMode> = new Set([
  'walk',
  'biped_swim',
  'quad_swim',
]);

const QUAD_UNIT_TYPES: ReadonlySet<string> = new Set([
  'quad',
  'quadmech',
  'quadmek',
  'quadomnimech',
  'quadomnimek',
  'quadvee',
]);
const TRIPOD_UNIT_TYPES: ReadonlySet<string> = new Set([
  'tripod',
  'tripodmech',
  'tripodmek',
  'tripodomnimech',
  'tripodomnimek',
]);
const MEK_LATERAL_UNIT_TYPES: ReadonlySet<string> = new Set([
  'battlemech',
  'battlemek',
  'mech',
  'mek',
  'omnimech',
  'omnimek',
  'industrialmech',
  'industrialmek',
  'lam',
  'landairmek',
  'landairmech',
  ...QUAD_UNIT_TYPES,
  ...TRIPOD_UNIT_TYPES,
]);

function canonicalUnitTypeToken(value: string | undefined): string | undefined {
  return value?.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export type LateralShiftUnitInput = Pick<
  IUnitGameState,
  | 'unitType'
  | 'combatState'
  | 'isQuad'
  | 'isTripod'
  | 'destroyedLocations'
  | 'conversionMode'
  | 'pendingConversionStepCount'
  | 'pendingConversionMpCost'
>;

function isQuadVeeVehicleConversionString(
  mode: IUnitGameState['conversionMode'],
): boolean {
  return mode === 'vehicle' || mode === 'tracked' || mode === 'wheeled';
}

/**
 * True when available typed facts prove this unit is a QuadVee in vehicle mode
 * (`MovePath.java:275-277` `QuadVee.CONV_MODE_VEHICLE`).
 */
export function isQuadVeeVehicleMode(
  unit: Pick<IUnitGameState, 'conversionMode' | 'isQuad' | 'unitType'>,
  capability?: Pick<IMovementCapability, 'movementMode' | 'unitHeightProfile'>,
): boolean {
  const profile = capability?.unitHeightProfile;
  const isQuadVee =
    profile?.kind === 'quadvee' ||
    canonicalUnitTypeToken(unit.unitType) === 'quadvee';
  return (
    (profile?.kind === 'quadvee' &&
      normalizedConversionMode(unit.conversionMode, profile) === 'vehicle') ||
    ((isQuadVee || unit.isQuad === true) &&
      isQuadVeeVehicleConversionString(unit.conversionMode)) ||
    (isQuadVee &&
      (capability?.movementMode === 'tracked' ||
        capability?.movementMode === 'wheeled'))
  );
}

/**
 * True when available typed facts prove this unit is an explicit QuadVee
 * converting during the current movement (`MovePath.java:275-277`
 * `getEntity() instanceof QuadVee && getEntity().isConvertingNow()`).
 * Does not infer QuadVee identity for ordinary QuadMeks lacking QuadVee facts.
 */
export function isQuadVeeConverting(
  unit: Pick<
    IUnitGameState,
    'unitType' | 'pendingConversionStepCount' | 'pendingConversionMpCost'
  >,
  capability?: Pick<IMovementCapability, 'unitHeightProfile'>,
  declaredConversion?: IDeclaredConversionEvidence,
): boolean {
  const isQuadVee =
    capability?.unitHeightProfile?.kind === 'quadvee' ||
    canonicalUnitTypeToken(unit.unitType) === 'quadvee';
  return (
    isQuadVee &&
    (hasPendingConversionMovementCost(pendingConversionMovementCost(unit)) ||
      (declaredConversion?.conversionStepCount ?? 0) > 0 ||
      (declaredConversion?.conversionMpCost ?? 0) > 0)
  );
}

/**
 * Resolve runtime movement capability and synchronize `mekLegProfile` from
 * `unit.isQuad` through one owner, excluding QuadVee vehicle mode and active
 * conversion (`MovePath.java:275-277`).
 */
export function resolveMovementCapabilityWithUnitLegProfile(
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
  declaredConversion?: IDeclaredConversionEvidence,
): IMovementCapability | undefined {
  if (!capability) return undefined;
  const resolved =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  if (
    isQuadVeeVehicleMode(unit, resolved) ||
    isQuadVeeConverting(unit, resolved, declaredConversion)
  ) {
    if (resolved.mekLegProfile !== 'quad') return resolved;
    const { mekLegProfile: _omitted, ...withoutQuadProfile } = resolved;
    return withoutQuadProfile;
  }
  return unit.isQuad === true && resolved.mekLegProfile !== 'quad'
    ? { ...resolved, mekLegProfile: 'quad' as const }
    : resolved;
}

/**
 * Extract explicit typed unit/chassis facts for lateral shift legality without
 * inferring missing facts. Returns `undefined` when the unit carries no
 * explicit chassis/unit-type/conversion facts (preserving legacy fixtures).
 */
export function lateralShiftUnitContextForUnit(
  unit: LateralShiftUnitInput,
  capability?: IMovementCapability,
  declaredConversion?: IDeclaredConversionEvidence,
): ILateralShiftUnitContext | undefined {
  const vehicleMode = isQuadVeeVehicleMode(unit, capability);
  const converting = isQuadVeeConverting(unit, capability, declaredConversion);
  const hasBadTripodLeg =
    unit.isTripod === true
      ? unit.destroyedLocations.some(isLegLocation)
      : undefined;

  if (
    unit.unitType === undefined &&
    unit.combatState === undefined &&
    unit.isQuad === undefined &&
    unit.isTripod === undefined &&
    !vehicleMode &&
    !converting
  ) {
    return undefined;
  }

  return {
    ...(unit.unitType !== undefined ? { unitType: unit.unitType } : {}),
    ...(unit.combatState !== undefined
      ? { combatStateKind: unit.combatState.kind }
      : {}),
    ...(unit.isQuad !== undefined ? { isQuad: unit.isQuad } : {}),
    ...(unit.isTripod !== undefined ? { isTripod: unit.isTripod } : {}),
    ...(hasBadTripodLeg !== undefined ? { hasBadTripodLeg } : {}),
    ...(vehicleMode ? { isQuadVeeVehicleMode: true } : {}),
    ...(converting ? { isQuadVeeConverting: true } : {}),
  };
}

function relativeDirection(
  from: IHexCoordinate,
  to: IHexCoordinate,
  facing: Facing,
): number | null {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  const direction = AXIAL_DIRECTION_DELTAS.findIndex(
    (delta) => delta.q === dq && delta.r === dr,
  );
  if (direction < 0) return null;
  return (6 + direction - facing) % 6;
}

/**
 * Forward lateral neighbor direction only (`relative === 1` right, `5` left).
 * Backward lateral steps (`relative === 2 | 4`, MegaMek `LateralBackwardStep`)
 * are explicitly out of scope and return `null`.
 */
export function maneuveringAceLateralShiftDirection(params: {
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
}): LateralShiftDirection | null {
  const relative = relativeDirection(params.from, params.to, params.facing);
  if (relative === 1) return 'right';
  if (relative === 5) return 'left';
  return null;
}

function isExplicitlyNonMekForLateralShift(
  capability: IMovementCapability | undefined,
  turnRules: IGroundTurnRules | undefined,
  movementContext: IMovementCostContext,
): boolean {
  const unitCtx = movementContext.lateralShiftUnit;

  // Non-Mek ground/air/water motive modes (including deferred VTOL/Hover
  // advanced maneuvers and LAM AirMek/Fighter modes).
  if (
    capability?.movementMode !== undefined &&
    !MEK_LATERAL_MOTIVE_MODES.has(capability.movementMode)
  ) {
    return true;
  }
  if (
    capability?.movementHeatProfile === 'none' ||
    capability?.movementHeatProfile === 'airmek'
  ) {
    return true;
  }
  const terrainProfile =
    capability?.movementTerrainProfile ??
    movementContext.movementTerrainProfile;
  if (terrainProfile === 'infantry') {
    return true;
  }
  if ((turnRules?.turnsAreFree ?? capability?.turnsAreFree) === true) {
    return true;
  }
  if (
    unitCtx?.combatStateKind === 'vehicle' ||
    unitCtx?.combatStateKind === 'proto' ||
    unitCtx?.combatStateKind === 'squad' ||
    unitCtx?.combatStateKind === 'platoon' ||
    (unitCtx?.combatStateKind === 'aero' &&
      capability?.unitHeightProfile?.kind !== 'lam')
  ) {
    return true;
  }
  const canonicalUnitType = canonicalUnitTypeToken(unitCtx?.unitType);
  if (
    canonicalUnitType !== undefined &&
    !MEK_LATERAL_UNIT_TYPES.has(canonicalUnitType)
  ) {
    return true;
  }
  return false;
}

/**
 * Raw MegaMek `canShift()` + `SideStepStep` surcharge (`0 | 1 | null`) for an
 * authoritative movement context (`movementContext !== undefined`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `MovePath.java:271-292`:
 *   - QuadMek (excluding QuadVee in vehicle mode or converting): allowed
 *     (no `countBadLegs()` gate).
 *   - BipedMek + Maneuvering Ace (including LandAirMek in Mek mode): allowed.
 *   - TripodMek with `countBadLegs() == 0`: allowed; damaged TripodMek blocked
 *     even with MA (`TripodMek` does not extend `BipedMek`).
 *   - VTOL MA cruise & VTOL/Hover `ADVANCED_GROUND_MOVEMENT_VEHICLE_ADVANCED_MANEUVERS`
 *     are explicitly deferred (blocked here).
 *   - All other non-Mek units (tracked/wheeled/naval/hydrofoil/sub/WiGE/rail/
 *     maglev/ProtoMek/Infantry/BA/Aero) blocked (`Infantry.java:751-755`).
 * - `SideStepStep.java:47-58`:
 *   - `entity.isUsingManAce() & (entity instanceof QuadMek)` -> `+0`.
 *   - All other legal ground shifters (ordinary QuadMek, BipedMek + MA,
 *     intact TripodMek with or without MA) -> `+1`.
 */
function authoritativeLateralShiftRawSurcharge(
  capability: IMovementCapability | undefined,
  turnRules: IGroundTurnRules | undefined,
  movementContext: IMovementCostContext,
): LateralShiftSurcharge | null {
  if (
    isExplicitlyNonMekForLateralShift(capability, turnRules, movementContext)
  ) {
    return null;
  }

  const unitCtx = movementContext.lateralShiftUnit;
  if (
    unitCtx?.isQuadVeeVehicleMode === true ||
    unitCtx?.isQuadVeeConverting === true
  ) {
    return null;
  }

  const hasMA = hasSPA(movementContext.pilotAbilities ?? [], 'maneuvering_ace');
  const canonicalUnitType = canonicalUnitTypeToken(unitCtx?.unitType);

  // TripodMek (`MovePath.java:290`, `SideStepStep.java:55-57`):
  // intact -> +1 even with MA; damaged or unproven -> blocked even with MA.
  const isTripod =
    unitCtx?.isTripod === true ||
    capability?.standUpCapability?.standUpLegProfile === 'tripod' ||
    (canonicalUnitType !== undefined &&
      TRIPOD_UNIT_TYPES.has(canonicalUnitType)) ||
    turnRules?.onlyFirstOfConsecutiveTurnsCosts === true;
  if (isTripod) {
    if (unitCtx?.hasBadTripodLeg === true) return null;
    const isIntactTripod =
      unitCtx?.hasBadTripodLeg === false ||
      turnRules?.onlyFirstOfConsecutiveTurnsCosts === true;
    return isIntactTripod ? 1 : null;
  }

  // QuadMek (`MovePath.java:272-277`, `SideStepStep.java:51-52,55-57`):
  // ordinary -> +1; with Maneuvering Ace -> +0.
  const isQuad =
    unitCtx?.isQuad === true ||
    (unitCtx?.isQuad !== false &&
      (capability?.mekLegProfile === 'quad' ||
        capability?.standUpCapability?.standUpLegProfile === 'quad' ||
        capability?.unitHeightProfile?.kind === 'quadvee' ||
        (canonicalUnitType !== undefined &&
          QUAD_UNIT_TYPES.has(canonicalUnitType))));
  if (isQuad) {
    return hasMA ? 0 : 1;
  }

  // BipedMek (`MovePath.java:281-282`, `SideStepStep.java:55-57`):
  // requires Maneuvering Ace -> +1.
  return hasMA ? 1 : null;
}

function hasForwardLateralGeometry(
  input: Pick<
    ILateralShiftEligibilityInput,
    'from' | 'to' | 'fromFacing' | 'toFacing' | 'movementType' | 'path'
  >,
): boolean {
  const path = input.path ?? [input.from, input.to];
  return (
    path.length === 2 &&
    input.fromFacing === input.toFacing &&
    input.movementType !== MovementType.Jump &&
    input.movementType !== MovementType.Stationary &&
    maneuveringAceLateralShiftDirection({
      from: input.from,
      to: input.to,
      facing: input.fromFacing,
    }) !== null
  );
}

export function canUseManeuveringAceBipedLateralShift(
  params: Omit<ILateralShiftEligibilityInput, 'path' | 'startsAfterStanding'>,
): boolean {
  if (
    !hasForwardLateralGeometry(params) ||
    !params.movementContext ||
    !hasSPA(params.movementContext.pilotAbilities ?? [], 'maneuvering_ace')
  ) {
    return false;
  }
  const turnRules = resolveGroundTurnRules(
    params.movementCapability,
    params.turnRules,
  );
  return (
    authoritativeLateralShiftRawSurcharge(
      params.movementCapability,
      turnRules,
      params.movementContext,
    ) !== null
  );
}

/**
 * Sole pure eligibility and surcharge owner for single-step forward lateral
 * shifts per pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * `MovePath.java:271-292` and `SideStepStep.java:47-58`, combined with
 * MekStation's strict cheaper-than-normal-turning invariant
 * (`lateralSurcharge < normalTurningCost`).
 *
 * Returns `0` (MA QuadMek) or `1` (MA BipedMek, ordinary QuadMek, intact
 * TripodMek) when legal and strictly cheaper than normal turning, or `null`
 * otherwise. Historical callers omitting `movementContext` retain unexpanded
 * geometry + `mekLegProfile === 'quad' ? 0 : 1` fallback semantics.
 */
export function resolveSingleForwardLateralShiftSurcharge(
  input: ILateralShiftEligibilityInput,
): LateralShiftSurcharge | null {
  if (!hasForwardLateralGeometry(input)) return null;

  const turnRules = resolveGroundTurnRules(
    input.movementCapability,
    input.turnRules,
  );
  const lateralSurcharge: LateralShiftSurcharge | null =
    input.movementContext !== undefined
      ? authoritativeLateralShiftRawSurcharge(
          input.movementCapability,
          turnRules,
          input.movementContext,
        )
      : input.movementCapability?.mekLegProfile === 'quad'
        ? 0
        : 1;
  if (lateralSurcharge === null) return null;

  const normalTurningCost =
    (input.startsAfterStanding === true ? 0 : turnRunMpCost(1, turnRules)) +
    turnRunMpCost(1, turnRules);
  return lateralSurcharge < normalTurningCost ? lateralSurcharge : null;
}

export interface ILateralShiftCostParams {
  readonly grid: IHexGrid;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly movementType: UnitMovementType;
  readonly movementContext?: IMovementCostContext;
}

export function calculateSingleForwardLateralShiftCost(
  params: ILateralShiftCostParams,
  surcharge: LateralShiftSurcharge,
): number {
  const entryCost = getHexMovementCost(
    params.grid,
    params.to,
    params.movementType,
    params.from,
    params.movementContext,
  );
  if (!Number.isFinite(entryCost)) return Infinity;
  return entryCost + surcharge;
}

export function calculateManeuveringAceBipedLateralShiftCost(
  params: ILateralShiftCostParams,
): number {
  return calculateSingleForwardLateralShiftCost(params, 1);
}

export function calculateManeuveringAceQuadLateralStepCost(
  params: ILateralShiftCostParams,
): number {
  return calculateSingleForwardLateralShiftCost(params, 0);
}
