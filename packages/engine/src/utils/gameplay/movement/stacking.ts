/**
 * Pure ground-board movement stacking and hex pass-through rule owner.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`):
 * - `Compute.java:567-761` (`stackingViolation`, `isEnemyIn`)
 * - `MoveStep.java:901-916,1314-1329,1360-1368,4105-4149`
 * - `Game.java:1812,1835-1846`; `Entity.java:2125-2133,2424-2432,3311-3313,14671-14677,15944-15948`
 * - `Mek.java:2162-2164,6236-6295,7167-7169`; `LandAirMek.java:1136-1141,1866-1870`
 * - `QuadVee.java:58,435-440`; `LargeSupportTank.java:59,292-299`; `SuperHeavyTank.java:60,341-348`
 * - `VTOL.java:75,724-731`; `SmallCraft.java:70,901-903`; `Dropship.java:72,538-546,581-589`
 * - `ConvInfantry.java:2025-2027`; `BattleArmor.java:69`
 */

import type {
  IMovementCapability,
  IMovementStackingDecision,
  IUnitGameState,
} from '@/types/gameplay';
import type { IUnitSightLevel } from '@/utils/gameplay/lineOfSight.types';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { isLargeSupportVehicle } from '@/utils/construction/vehicle/engine';
import { getSurvivingTroopers } from '@/utils/gameplay/battlearmor/state';
import { deriveTargetIsAirborne } from '@/utils/gameplay/combatAirborne';
import { isPlatoonDestroyed } from '@/utils/gameplay/infantry/state';
import { isDropShipUnit } from '@/utils/gameplay/unitFootprint';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import {
  isLamUnitType,
  isMekFamilyUnitTypeKey,
  isQuadVeeUnitType,
  isSuperHeavyMekUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import { normalizeNonNegativeInteger } from './altitudeControlAccounting';
import {
  resolveRuntimeMovementCapability,
  runtimeMovementAltitudeControlContext,
} from './runtimeCapability';
import {
  isExplicitQuadVeeVehicleMode,
  normalizedConversionMode,
} from './runtimeConversionMode';
import { squadAltitude } from './squadFlight';
import {
  GROUND_MOTION_BY_KEY,
  NAVAL_MOTIONS,
  SURFACE_MOTIONS,
  TYPE_BUCKET_BY_KEY,
} from './stackingTables';

export interface IMovementStackingUnit {
  readonly unit: IUnitGameState;
  readonly capability?: IMovementCapability;
}

export type { IMovementStackingDecision } from '@/types/gameplay';

const MAX_TOTAL_UNITS_PER_HEX = 4;
const MAX_FRIENDLY_UNITS_PER_HEX = 2;
const SUPERHEAVY_VTOL_MAX_STANDARD_TONS = 30;
const DROPSHIP_AERODYNE_HEIGHT = 4;
const DROPSHIP_SPHEROID_HEIGHT = 9;

const ALL_ALLOWED: IMovementStackingDecision = Object.freeze({
  canEndGround: true,
  canEndJump: true,
  canPassGround: true,
  canLeaveStart: true,
});

interface IResolvedUnit extends IUnitSightLevel {
  readonly unit: IUnitGameState;
  readonly isMek: boolean;
  readonly isLamFighter: boolean;
  readonly isStackingMek: boolean;
  readonly isInfantry: boolean;
  readonly isDropship: boolean;
  readonly isLargeSupportTank: boolean;
  readonly isLargeSupport: boolean;
  readonly elev: number;
  readonly stackingLow: number;
  readonly stackingHigh: number;
  readonly enemyLow: number;
  readonly enemyHigh: number;
}

const isFiniteNumber = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value);

function isCombatStateActive(unit: IUnitGameState): boolean {
  const cs = unit.combatState;
  if (!cs) return true;
  switch (cs.kind) {
    case 'aero':
      return !cs.state.destroyed && !cs.state.offMap;
    case 'vehicle':
    case 'proto':
      return !cs.state.destroyed;
    case 'platoon':
      return !isPlatoonDestroyed(cs.state);
    case 'squad':
      return !cs.state.destroyed && getSurvivingTroopers(cs.state) > 0;
  }
}

function isAirborneAeroOrSpace(unit: IUnitGameState): boolean {
  if (TYPE_BUCKET_BY_KEY[normalizedKey(unit.unitType)] === 'space') return true;
  if (unit.combatState?.kind === 'aero')
    return deriveTargetIsAirborne(unit) === true;
  if (
    unit.combatState?.kind === 'vehicle' ||
    unit.combatState?.kind === 'proto'
  ) {
    return (
      unit.combatState.state.altitude === undefined && unit.isAirborne === true
    );
  }
  const hasAirMekElev =
    !isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
    }) && runtimeMovementAltitudeControlContext(unit) !== undefined;
  return !hasAirMekElev && unit.isAirborne === true;
}

/**
 * Pure ground-board occupancy eligibility (`Game.java:1812`,
 * `Entity.java:2424-2432,15944-15948`, `Compute.java:640-642,681-683,754`).
 */
export function isMovementOccupant(unit: IUnitGameState): boolean {
  return (
    getUnitOperability(unit).onField &&
    isCombatStateActive(unit) &&
    unit.isPassenger !== true &&
    unit.isMakingDFA !== true &&
    !isAirborneAeroOrSpace(unit)
  );
}

/**
 * True when `unit` is an active grounded DropShip whose 7-hex footprint
 * (`Dropship.java:581-589`, `Compute.java:589,595-597`) must be expanded.
 */
export function isGroundedDropShipOccupant(unit: IUnitGameState): boolean {
  return isMovementOccupant(unit) && isDropShipUnit(unit);
}

const isSameBoard = (a: IUnitGameState, b: IUnitGameState): boolean =>
  a.boardId === undefined || b.boardId === undefined || a.boardId === b.boardId;

const isChainWhipGrappled = (unit: IUnitGameState): boolean =>
  unit.isChainWhipGrappled !== undefined
    ? unit.isChainWhipGrappled
    : unit.grappleSide === 'left' || unit.grappleSide === 'right';

const bandsOverlap = (
  aLow: number,
  aHigh: number,
  bLow: number,
  bHigh: number,
): boolean => aLow <= bHigh && aHigh >= bLow;

function resolveUnit(
  entry: IMovementStackingUnit,
  waterDepth: number,
): IResolvedUnit {
  const { unit } = entry;
  const cap = resolveRuntimeMovementCapability(unit, entry.capability);
  const profile = cap?.unitHeightProfile ?? entry.capability?.unitHeightProfile;
  const typeKey = normalizedKey(unit.unitType);
  const bucket = TYPE_BUCKET_BY_KEY[typeKey];
  const motionKey = normalizedKey(unit.motionType ?? cap?.movementMode);
  const groundMotion =
    unit.combatState?.kind === 'vehicle'
      ? unit.combatState.state.motionType
      : motionKey.length > 0
        ? GROUND_MOTION_BY_KEY[motionKey]
        : undefined;

  const isLam =
    isLamUnitType(typeKey) ||
    profile?.kind === 'lam' ||
    unit.conversionMode === 'fighter' ||
    unit.conversionMode === 'airmek' ||
    unit.conversionMode === 'airmech';
  const lamMode = isLam
    ? (normalizedConversionMode(unit.conversionMode, { kind: 'lam' }) ?? 'mek')
    : undefined;
  const isLamFighter = lamMode === 'fighter';
  const isQuadVee = isQuadVeeUnitType(typeKey) || profile?.kind === 'quadvee';
  const isQuadVeeVehicle = isExplicitQuadVeeVehicleMode({
    conversionMode: unit.conversionMode,
    unitType: unit.unitType,
    movementMode: cap?.movementMode ?? entry.capability?.movementMode,
    unitHeightProfile: profile,
  });

  const isDropship = isDropShipUnit(unit);
  const isSmallCraft = isDropship || bucket === 'smallcraft';
  const isInfantry =
    unit.combatState?.kind === 'platoon' ||
    unit.combatState?.kind === 'squad' ||
    bucket === 'infantry' ||
    cap?.movementTerrainProfile === 'infantry' ||
    profile?.kind === 'infantry_mount' ||
    ((unit.infantryMounted !== undefined ||
      unit.infantryMountHeight !== undefined) &&
      !isMekFamilyUnitTypeKey(typeKey) &&
      unit.combatState === undefined);
  const isProtoMek = unit.combatState?.kind === 'proto' || bucket === 'proto';
  const isPureAero =
    !isLam &&
    (unit.combatState?.kind === 'aero' ||
      isSmallCraft ||
      bucket === 'aero' ||
      bucket === 'space');
  const isVtol = groundMotion === GroundMotionType.VTOL || bucket === 'vtol';
  const isSuperHeavyTank = bucket === 'superheavy_tank';
  const isVehicle =
    !isLam &&
    !isQuadVee &&
    (unit.combatState?.kind === 'vehicle' ||
      isVtol ||
      bucket === 'vehicle' ||
      bucket === 'support_vehicle' ||
      bucket === 'large_support_tank' ||
      isSuperHeavyTank);

  const isLargeSupportTank =
    bucket === 'large_support_tank' ||
    (bucket === 'support_vehicle' &&
      !isVtol &&
      isFiniteNumber(unit.tonnage) &&
      groundMotion !== undefined &&
      isLargeSupportVehicle(unit.tonnage, groundMotion));

  const explicitSuperHeavy = isSuperHeavyMekUnitType(typeKey);
  const isExplicitMek =
    isLam ||
    isQuadVee ||
    isMekFamilyUnitTypeKey(typeKey) ||
    explicitSuperHeavy ||
    unit.isQuad === true ||
    unit.isTripod === true;
  const isMek =
    isExplicitMek ||
    (!(isInfantry || isProtoMek || isPureAero || isVehicle) &&
      typeKey.length === 0);
  const isSuperHeavyMek =
    isMek &&
    (explicitSuperHeavy ||
      (isFiniteNumber(unit.tonnage) && isSuperHeavy(unit.tonnage)));

  let height = 0;
  if (isMek && unit.prone === true) height = 0;
  else if (unit.infantryMounted === false) height = 0;
  else if (isFiniteNumber(unit.infantryMountHeight))
    height = normalizeNonNegativeInteger(unit.infantryMountHeight);
  else if (isFiniteNumber(unit.unitHeight))
    height = normalizeNonNegativeInteger(unit.unitHeight);
  else if (lamMode === 'airmek' || isLamFighter || isQuadVeeVehicle) height = 0;
  else if (isFiniteNumber(cap?.unitHeight))
    height = normalizeNonNegativeInteger(cap.unitHeight);
  else if (isDropship) {
    height = motionKey.includes('spheroid')
      ? DROPSHIP_SPHEROID_HEIGHT
      : DROPSHIP_AERODYNE_HEIGHT;
  } else if (isSmallCraft || isLargeSupportTank || isSuperHeavyTank) height = 1;
  else if (isMek) height = isSuperHeavyMek ? 2 : 1;
  else if (
    isVtol &&
    isFiniteNumber(unit.tonnage) &&
    unit.tonnage > SUPERHEAVY_VTOL_MAX_STANDARD_TONS
  ) {
    height = 1;
  }

  const altCtx =
    isQuadVeeVehicle && unit.combatState === undefined
      ? undefined
      : runtimeMovementAltitudeControlContext(unit);
  const ridesSurface =
    SURFACE_MOTIONS.has(groundMotion) ||
    isVtol ||
    lamMode === 'airmek' ||
    unit.terrainGear?.includes('amphibious') === true ||
    cap?.waterCapability?.fullyAmphibious === true;
  // Levels are counted from the hex surface, so a submerged unit is below 0,
  // and a squad that flies is at its recorded altitude.
  const flown = squadAltitude(unit) ?? 0;
  const heldLevel = altCtx
    ? normalizeNonNegativeInteger(altCtx.altitudeControlAltitude)
    : flown > 0
      ? flown
      : ridesSurface
        ? 0
        : undefined;
  const elev = heldLevel ?? 0 - waterDepth;
  const inBuilding =
    typeof unit.occupiedBuildingId === 'string' &&
    unit.occupiedBuildingId.trim().length > 0;

  return {
    unit,
    isMek,
    isLamFighter,
    isStackingMek: (isMek && !isLamFighter) || isSmallCraft,
    isInfantry,
    isDropship,
    isLargeSupportTank,
    isLargeSupport: isLargeSupportTank || isDropship || isSuperHeavyMek,
    heldLevel,
    hovers: groundMotion === GroundMotionType.HOVER,
    naval: NAVAL_MOTIONS.has(groundMotion),
    elev,
    height,
    stackingLow: elev,
    stackingHigh: inBuilding ? elev : elev + height,
    enemyLow: elev,
    enemyHigh: elev + height,
  };
}

/**
 * Where a unit's top is for a line of sight (`Entity.relHeight`,
 * Entity.java:3320). Undefined for an aircraft in flight.
 */
export function unitSightLevel(
  unit: IUnitGameState,
): IUnitSightLevel | undefined {
  if (isAirborneAeroOrSpace(unit)) return undefined;
  const { heldLevel, height, hovers, naval } = resolveUnit({ unit }, 0);
  return { heldLevel, height, hovers, naval };
}

/** A support vehicle so large that units get on and off from beside it. */
export const isLargeSupportTank = (unit: IUnitGameState): boolean =>
  resolveUnit({ unit }, 0).isLargeSupportTank;

/**
 * The unit that makes the hex one too many for `mover`, as
 * `Compute.stackingViolation` returns it. Of two friends already there it
 * names the last, where MegaMek rolls a die for one of them.
 */
function violatorAmong(
  mover: IResolvedUnit,
  others: readonly IResolvedUnit[],
): string | undefined {
  let totalUnits = 1;
  let friendlyOthers = 0;

  for (const other of others) {
    if (
      !bandsOverlap(
        mover.stackingLow,
        mover.stackingHigh,
        other.stackingLow,
        other.stackingHigh,
      )
    ) {
      continue;
    }
    if (mover.isStackingMek && other.isStackingMek) {
      const grappledExempt =
        mover.isMek &&
        !mover.isLamFighter &&
        other.isMek &&
        !other.isLamFighter &&
        other.unit.grappledUnitId === mover.unit.id &&
        !isChainWhipGrappled(other.unit);
      if (!grappledExempt) return other.unit.id;
    }
    if (mover.isLargeSupport && !other.isInfantry) return other.unit.id;
    if (other.isLargeSupport && !mover.isInfantry) return other.unit.id;
    totalUnits += 1;
    if (totalUnits > MAX_TOTAL_UNITS_PER_HEX) return other.unit.id;
    if (other.unit.side === mover.unit.side) {
      friendlyOthers += 1;
      if (friendlyOthers >= MAX_FRIENDLY_UNITS_PER_HEX) return other.unit.id;
    }
  }
  return undefined;
}

/** The occupants that count for `mover`, itself and its rider apart. */
function countedOthers(
  mover: IMovementStackingUnit,
  occupants: readonly IMovementStackingUnit[],
  waterDepth: number,
): readonly IResolvedUnit[] {
  // A swarming squad travels with its host, so it blocks no hex for it.
  const seenIds = new Set<string>([mover.unit.id]);
  const rider = mover.unit.swarmedByUnitId;
  if (rider !== undefined) seenIds.add(rider);
  const others: IResolvedUnit[] = [];

  for (const candidate of occupants) {
    if (seenIds.has(candidate.unit.id)) continue;
    seenIds.add(candidate.unit.id);
    if (!isMovementOccupant(candidate.unit)) continue;
    if (!isSameBoard(mover.unit, candidate.unit)) continue;
    others.push(resolveUnit(candidate, waterDepth));
  }
  return others;
}

/**
 * The unit that must leave when `mover` ends in a hex with `occupants`, or
 * undefined when they may all stand there. Whoever pushes, falls or slides
 * into a hex asks this (TWGameManager.java:4674, 9513, 9785, 17061).
 */
export function stackingViolator(
  mover: IMovementStackingUnit,
  occupants: readonly IMovementStackingUnit[],
  waterDepth = 0,
): string | undefined {
  if (isAirborneAeroOrSpace(mover.unit)) return undefined;
  return violatorAmong(
    resolveUnit(mover, waterDepth),
    countedOthers(mover, occupants, waterDepth),
  );
}

/**
 * Evaluate normal ground-board movement and jump-landing stacking/pass-through
 * legality for `mover` against all `occupants` on one candidate hex (including
 * `mover` when present). `waterDepth` is the depth of water a unit on the
 * bottom of that hex stands in (0 on dry ground, ice and bridges).
 */
export function movementStackingDecision(
  mover: IMovementStackingUnit,
  occupants: readonly IMovementStackingUnit[],
  waterDepth = 0,
): IMovementStackingDecision {
  if (isAirborneAeroOrSpace(mover.unit)) return ALL_ALLOWED;

  const moverResolved = resolveUnit(mover, waterDepth);
  const others = countedOthers(mover, occupants, waterDepth);
  if (others.length === 0) return ALL_ALLOWED;

  const stackingViolation = violatorAmong(moverResolved, others) !== undefined;
  let blockedByEnemyMekEntry = false;
  let blockedByEnemyExit = false;
  let blockedByLargeSupportExit = false;

  for (const other of others) {
    const enemyOverlap = bandsOverlap(
      moverResolved.enemyLow,
      moverResolved.enemyHigh,
      other.enemyLow,
      other.enemyHigh,
    );
    if (other.unit.side !== moverResolved.unit.side && enemyOverlap) {
      if (moverResolved.isMek && other.isMek) blockedByEnemyMekEntry = true;
      if (!(moverResolved.isMek && other.isInfantry)) blockedByEnemyExit = true;
    }
    if (!moverResolved.isInfantry) {
      if (
        (other.isLargeSupportTank || other.isDropship) &&
        moverResolved.elev <= other.elev + other.height
      ) {
        blockedByLargeSupportExit = true;
      }
      // At any level (MoveStep.java:4142-4146).
      if (moverResolved.isLargeSupportTank && !other.isInfantry) {
        blockedByLargeSupportExit = true;
      }
    }
  }

  return {
    canEndGround: !stackingViolation && !blockedByEnemyMekEntry,
    canEndJump: !stackingViolation,
    canPassGround:
      !blockedByEnemyMekEntry &&
      !blockedByEnemyExit &&
      !blockedByLargeSupportExit,
    canLeaveStart: !blockedByLargeSupportExit,
  };
}
