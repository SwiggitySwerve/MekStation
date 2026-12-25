/**
 * Construction constants from TechManual
 */

import { isSuperHeavyTank } from '@/services/conversion/blkVehicleArmorLayout';

// Heat sink capacity per unit
export const HEAT_SINK_CAPACITY_SINGLE = 1;
export const HEAT_SINK_CAPACITY_DOUBLE = 2;

// Validation limits
export const ENGINE_RATING_MIN = 10;

export const ENGINE_RATING_INCREMENT = 5;

// Weight calculation
export const STRUCTURE_WEIGHT_PERCENT = 0.1;
export const COCKPIT_WEIGHT_STANDARD = 3;

// =====================================================
// UNIT TONNAGE RANGES - Canonical per-unit-type limits
// Source: TechManual and Total Warfare
// =====================================================

/**
 * BattleMech tonnage range (10-200, step 5).
 * Ultralight: 10-15, Standard: 20-100, Superheavy: 105-200.
 * MegaMek 48fcb2f64: TestMek.java:1814-1820; Mek.java:1068-1069.
 */
export const BATTLEMECH_TONNAGE = { min: 10, max: 200, step: 5 } as const;

/**
 * Heaviest combat vehicle MegaMek accepts for a motion type, ordinary or
 * SuperHeavy (`TestTank.maxTonnage`, TestTank.java:132-141). With
 * `getSupportVehicleMaxTonnage` the one owner of vehicle maximum tonnage: the
 * vehicle source rules and `getVehicleMaxTonnage` read these two.
 */
export function getTankMaxTonnage(
  motionType: string | undefined,
  superHeavy: boolean,
): number {
  switch ((motionType ?? '').toLowerCase()) {
    case 'wheeled':
    case 'wige':
    case 'glider': // EntityMovementMode.parseFromString alias of WiGE
      return superHeavy ? 160 : 80;
    case 'hover':
      return superHeavy ? 100 : 50;
    case 'vtol':
      return superHeavy ? 60 : 30;
    case 'naval':
    case 'submarine':
      return superHeavy ? 555 : 300;
    case 'hydrofoil':
      return 100; // not eligible for SuperHeavy
    default:
      return superHeavy ? 200 : 100;
  }
}

/**
 * Heaviest support vehicle for a motion type: `SVType.maxTonnage`
 * (TestSupportVehicle.java:87-107), SVType by movement mode (:146-166).
 * Airship and fixed-wing are not ground motion types here.
 */
export function getSupportVehicleMaxTonnage(
  motionType: string | undefined,
): number {
  switch ((motionType ?? '').toLowerCase()) {
    case 'wheeled':
      return 160;
    case 'hover':
      return 100;
    case 'vtol':
      return 60;
    case 'wige':
    case 'glider':
      return 240;
    case 'naval':
    case 'submarine':
    case 'hydrofoil':
      return 300;
    case 'rail':
    case 'maglev':
      return 600;
    default:
      return 200; // TRACKED
  }
}

/**
 * Heaviest vehicle of a motion type, for callers that know only the weight. A
 * combat vehicle may reach the SuperHeavy limit when MegaMek's loader builds a
 * SuperHeavyTank for that motion type at some weight (`isSuperHeavyTank`,
 * BLKTankFile.java:94-123; any VTOL over 30 t, VTOL.java:729). Rail, Maglev
 * and Hydrofoil tanks never load as SuperHeavy, so they keep the ordinary limit.
 */
export function getVehicleMaxTonnage(
  motionType: string | undefined,
  support: boolean,
): number {
  if (support) return getSupportVehicleMaxTonnage(motionType);
  const canBeSuperHeavy =
    (motionType ?? '').toLowerCase() === 'vtol' ||
    isSuperHeavyTank(motionType, Number.POSITIVE_INFINITY);
  return getTankMaxTonnage(motionType, canBeSuperHeavy);
}

/**
 * Lightest vehicle: 1 t for a combat vehicle. A support vehicle has no 1 t
 * floor in `TestSupportVehicle` (the corpus holds 18 valid ones under 1 t, down
 * to the 0.04 t HTE Micro-Copter); weights are kept to the kilogram
 * (`TestSupportVehicle.ceilWeight`, :756-765), so 0.001 t is the least a
 * positive weight can be.
 */
export function getVehicleMinTonnage(support: boolean): number {
  return support ? 0.001 : 1;
}

/**
 * VTOL tonnage range (1-60). A VTOL over 30 t is SuperHeavy (VTOL.java:729)
 * and may reach 60 t.
 */
export const VTOL_TONNAGE = {
  min: 1,
  max: getTankMaxTonnage('VTOL', true),
  step: 1,
} as const;

/** Aerospace Fighter tonnage range (5-100) */
export const AEROSPACE_TONNAGE = { min: 5, max: 100, step: 5 } as const;

/** Conventional Fighter tonnage range (5-50) */
export const CONVENTIONAL_FIGHTER_TONNAGE = {
  min: 5,
  max: 50,
  step: 5,
} as const;

/** Small Craft tonnage range (100-200) */
export const SMALL_CRAFT_TONNAGE = { min: 100, max: 200, step: 100 } as const;
