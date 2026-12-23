/**
 * Vehicle Firing Arc Calculation
 *
 * Ground vehicles use MegaMek's default chassis arc constants: Front/Rear are
 * the 120-degree forward/rear intervals and Left/Right are the 60-degree side
 * intervals. Turret weapons are currently represented as 360-degree coverage
 * unless locked. Sponson turrets are represented as a 180-degree front-side
 * hemisphere.
 *
 * @spec openspec/changes/add-vehicle-combat-behavior/specs/firing-arc-calculation/spec.md
 */

import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  IHexCoordinate,
  type IUnitGameState,
  IVehicleCombatState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import { calculateFiringArc } from './firingArc';

// =============================================================================
// Arc Span Table (degrees)
// =============================================================================

/**
 * Degree span for each basic chassis arc. Full 360 degrees is covered by:
 *   Front (120) + Right Side (60) + Rear (120) + Left Side (60) = 360.
 */
export const VEHICLE_ARC_DEGREES: Readonly<Record<FiringArc, number>> = {
  [FiringArc.Front]: 120,
  [FiringArc.Left]: 60,
  [FiringArc.Right]: 60,
  [FiringArc.Rear]: 120,
};

// =============================================================================
// Turret Arc
// =============================================================================

/**
 * Arc span for a turret given its type and lock state.
 *  - Single / Dual: 360° (or Front if locked).
 *  - Chin: 360° (a +1 pivot penalty fires when the turret rotated this
 *    turn — see `calculateChinTurretPivotModifier` in `toHit/vehicleModifiers.ts`).
 *  - Sponson (left/right): 180° forward-side hemisphere — modeled as two
 *    arcs (Front + same-side Side).
 *  - None: no turret arc.
 *
 * Returns `null` for NONE; returns the set of arcs the turret weapon can
 * reach (relative to chassis facing).
 */
export function getTurretArcs(
  turretType: TurretType | undefined,
  locked: boolean,
): readonly FiringArc[] {
  if (!turretType || turretType === TurretType.NONE) return [];

  if (locked) {
    return [FiringArc.Front];
  }

  switch (turretType) {
    case TurretType.SINGLE:
    case TurretType.DUAL:
    case TurretType.CHIN:
      return [FiringArc.Front, FiringArc.Left, FiringArc.Right, FiringArc.Rear];
    case TurretType.SPONSON_LEFT:
      return [FiringArc.Front, FiringArc.Left];
    case TurretType.SPONSON_RIGHT:
      return [FiringArc.Front, FiringArc.Right];
    default:
      return [];
  }
}

// =============================================================================
// Location-Based Firing Arc
// =============================================================================

/**
 * Compute which firing arc a weapon mounted at `mountLocation` covers
 * relative to chassis facing, given turret lock state.
 *
 * For body-mounted or chassis weapons we return the `FiringArc` that matches
 * the mount location (Front/Left/Right/Rear). For turret-mounted weapons we
 * return 360° coverage (all four arcs) or Front if locked.
 */
export function getVehicleWeaponArcs(params: {
  readonly mountLocation: VehicleLocation | VTOLLocation;
  readonly isTurretMounted: boolean;
  readonly isSponsonMounted: boolean;
  readonly turretType?: TurretType;
  readonly turretLocked: boolean;
  readonly isSecondary?: boolean;
  readonly secondaryTurretType?: TurretType;
  readonly secondaryTurretLocked?: boolean;
}): readonly FiringArc[] {
  if (params.isTurretMounted) {
    if (params.isSecondary) {
      return getTurretArcs(
        params.secondaryTurretType,
        params.secondaryTurretLocked ?? false,
      );
    }
    return getTurretArcs(params.turretType, params.turretLocked);
  }

  if (params.isSponsonMounted) {
    // Sponsons are effectively turrets of type SPONSON_LEFT / SPONSON_RIGHT;
    // caller typically specifies the side via mountLocation.
    if (params.mountLocation === VehicleLocation.LEFT) {
      return getTurretArcs(TurretType.SPONSON_LEFT, params.turretLocked);
    }
    if (params.mountLocation === VehicleLocation.RIGHT) {
      return getTurretArcs(TurretType.SPONSON_RIGHT, params.turretLocked);
    }
  }

  // Chassis-mounted weapon: fires in the arc matching its location.
  switch (params.mountLocation) {
    case VehicleLocation.BODY:
    case VTOLLocation.BODY:
    case VehicleLocation.FRONT:
      return [FiringArc.Front];
    case VehicleLocation.LEFT:
      return [FiringArc.Left];
    case VehicleLocation.RIGHT:
      return [FiringArc.Right];
    case VehicleLocation.REAR:
      return [FiringArc.Rear];
    default:
      return [];
  }
}

/**
 * True if the vehicle's weapon (per its mount config + lock state) can reach
 * the attacker from `attackerPos`.
 */
export function canVehicleWeaponReach(params: {
  readonly attackerPos: IHexCoordinate;
  readonly targetPos: IHexCoordinate;
  readonly targetFacing: Facing;
  readonly mountLocation: VehicleLocation | VTOLLocation;
  readonly isTurretMounted: boolean;
  readonly isSponsonMounted: boolean;
  readonly turretType?: TurretType;
  readonly turretLocked: boolean;
}): boolean {
  const attackerArc = calculateFiringArc(
    params.attackerPos,
    params.targetPos,
    params.targetFacing,
  );
  const coverage = getVehicleWeaponArcs({
    mountLocation: params.mountLocation,
    isTurretMounted: params.isTurretMounted,
    isSponsonMounted: params.isSponsonMounted,
    turretType: params.turretType,
    turretLocked: params.turretLocked,
  });
  return coverage.includes(attackerArc);
}

// =============================================================================
// Convenience
// =============================================================================

/**
 * True if the vehicle's primary turret cannot turn: locked, or jammed until
 * the crew clears it (Tank.java:506).
 */
export function isPrimaryTurretLocked(state: IVehicleCombatState): boolean {
  return (
    state.turretLock.primaryLocked || state.turretLock.primaryJammed === true
  );
}

/**
 * True if the vehicle's secondary turret is currently locked or jammed.
 */
export function isSecondaryTurretLocked(state: IVehicleCombatState): boolean {
  return (
    state.turretLock.secondaryLocked ||
    state.turretLock.secondaryJammed === true
  );
}

/** A represented primary turret with a surviving location. */
export function hasAvailableTurret(targetState: IUnitGameState): boolean {
  if (targetState.combatState?.kind !== 'vehicle') {
    return false;
  }

  const vehicleState = targetState.combatState.state;
  const turretType = vehicleState.turretType;
  const representedTurret =
    turretType === TurretType.SINGLE ||
    turretType === TurretType.DUAL ||
    turretType === TurretType.CHIN;
  if (!representedTurret) {
    return false;
  }

  const armor = vehicleState.armor as Record<string, number>;
  const structure = vehicleState.structure as Record<string, number>;
  const turretKey =
    vehicleState.motionType === GroundMotionType.VTOL
      ? VTOLLocation.TURRET
      : VehicleLocation.TURRET;
  return (
    !vehicleState.destroyedLocations.includes(turretKey) &&
    (armor[turretKey] !== undefined || structure[turretKey] !== undefined)
  );
}

/** True when a second turret stands beside the first (`Tank.hasNoDualTurret`). */
export function hasTwoTurrets(targetState: IUnitGameState): boolean {
  if (targetState.combatState?.kind !== 'vehicle') return false;
  const { turretType, structure } = targetState.combatState.state;
  return (
    turretType === TurretType.DUAL &&
    (structure as Record<string, number>)[VehicleLocation.TURRET_2] !==
      undefined
  );
}
