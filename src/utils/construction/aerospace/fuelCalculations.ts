/**
 * Aerospace Fuel Calculations
 *
 * Fuel tonnage minimums by sub-type, fuel points per ton by engine type,
 * and burn-rate constants for future combat use.
 *
 * @spec openspec/changes/add-aerospace-construction/specs/aerospace-unit-system/spec.md
 * Requirement: Fuel Tonnage Minimum
 */

import { ceilToHalfTon, ceilComponentTons } from '@/utils/physical/weightUtils';

import {
  AerospaceEngineType,
  AerospaceSubType,
} from '../../../types/unit/AerospaceInterfaces';

// ============================================================================
// Fuel Minimums by Sub-Type
// ============================================================================

/**
 * Minimum fuel tonnage required per aerospace sub-type.
 * ASF: 5 tons, CF: 2 tons, Small Craft: 20 tons.
 */
export const FUEL_MINIMUM_TONS: Record<AerospaceSubType, number> = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: 5,
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: 2,
  [AerospaceSubType.SMALL_CRAFT]: 20,
};

// ============================================================================
// Fuel Points Per Ton by Engine Type
// ============================================================================

/**
 * Fuel points generated per ton of fuel by engine type.
 * Fusion: 80 pts/ton, ICE: 40 pts/ton, FuelCell: 60 pts/ton.
 * XL and CompactFusion use the same burn rate as standard Fusion.
 */
export const FUEL_POINTS_PER_TON: Record<AerospaceEngineType, number> = {
  [AerospaceEngineType.FUSION]: 80,
  [AerospaceEngineType.XL]: 80,
  [AerospaceEngineType.COMPACT_FUSION]: 80,
  [AerospaceEngineType.ICE]: 40,
  [AerospaceEngineType.FUEL_CELL]: 60,
};

/**
 * Thrust points burned per thrust point used per turn.
 * Stored for future combat use (add-aerospace-combat-behavior).
 * Per TechManual: 1 thrust point costs 1 fuel point per hex of thrust applied.
 */
export const FUEL_BURN_PER_THRUST_POINT = 1;

// ============================================================================
// Calculation Functions
// ============================================================================

/**
 * Compute total fuel points from fuel tonnage and engine type.
 * fuelPoints = floor(fuelTons × pointsPerTon + 0.001), the pinned MegaMek
 * rule (Aero.setFuelTonnage). The 0.001 keeps a tonnage stored as
 * fuelPoints / pointsPerTon from flooring one point low (123 / 60 * 60 is
 * 122.99999999999999).
 */
export function calculateFuelPoints(
  fuelTons: number,
  engineType: AerospaceEngineType,
): number {
  return fuelPointsForRate(fuelTons, FUEL_POINTS_PER_TON[engineType]);
}

/** Aero.setFuelTonnage, including support aircraft with a mass-dependent rate. */
export function fuelPointsForRate(
  fuelTons: number,
  pointsPerTon: number,
): number {
  return Math.floor(pointsPerTon * fuelTons + 0.001);
}

/**
 * Return the minimum fuel tonnage for a sub-type.
 */
export function minFuelTons(subType: AerospaceSubType): number {
  return FUEL_MINIMUM_TONS[subType];
}

// ============================================================================
// Pinned MegaMek Source Fuel Mass (48fcb2f64)
// ============================================================================

type AerospaceFuelContext =
  | { readonly family: 'aerospaceFighter' | 'conventionalFighter' }
  | {
      readonly family:
        | 'smallCraft'
        | 'dropShip'
        | 'jumpShip'
        | 'warShip'
        | 'spaceStation';
      readonly tonnage: number;
      readonly primitive: boolean;
      readonly originalBuildYear: number;
    };

export type AerospaceFuelInput = AerospaceFuelContext & {
  readonly fuelPoints: number;
};

/** SmallCraft.java:377-394 (MegaMek 48fcb2f64). */
function smallCraftPrimitiveFuelFactor(year: number): number {
  if (year >= 2500) return 1.0;
  if (year >= 2400) return 1.2;
  if (year >= 2300) return 1.4;
  if (year >= 2251) return 1.5;
  if (year >= 2201) return 1.7;
  if (year >= 2151) return 1.9;
  return 2.2;
}

/** Dropship.java:399-416 (MegaMek 48fcb2f64). Distinct year bands from SmallCraft. */
function dropshipPrimitiveFuelFactor(year: number): number {
  if (year >= 2500) return 1.0;
  if (year >= 2400) return 1.1;
  if (year >= 2351) return 1.3;
  if (year >= 2251) return 1.4;
  if (year >= 2201) return 1.6;
  if (year >= 2151) return 1.8;
  return 2.0;
}

/** Jumpship.java:656-669 (MegaMek 48fcb2f64). Inherited by Warship and SpaceStation. */
function capitalPrimitiveFuelFactor(year: number): number {
  if (year >= 2300) return 1.0;
  if (year >= 2251) return 1.1;
  if (year >= 2201) return 1.4;
  if (year >= 2151) return 1.7;
  return 2.0;
}

/** Dropship.java:347-365 (MegaMek 48fcb2f64). */
function dropshipBaseFuelPointsPerTon(tonnage: number): number {
  if (tonnage < 400) return 80;
  if (tonnage < 800) return 70;
  if (tonnage < 1200) return 60;
  if (tonnage < 1900) return 50;
  if (tonnage < 3000) return 40;
  if (tonnage < 20000) return 30;
  if (tonnage < 40000) return 20;
  return 10;
}

/** Jumpship.java:622-630 (MegaMek 48fcb2f64). */
function capitalBaseFuelPointsPerTon(tonnage: number): number {
  if (tonnage < 110000) return 10;
  if (tonnage < 250000) return 5;
  return 2.5;
}

/**
 * Pinned MegaMek fuel points per ton (`getFuelPointsPerTon`).
 * MegaMek 48fcb2f64: Aero.java:1067-1072,1111-1113; ConvFighter.java:94-96;
 * SmallCraft.java:377-394; Dropship.java:347-370,399-416;
 * Jumpship.java:622-635,656-669.
 */
export function aerospaceFuelPointsPerTon(input: AerospaceFuelContext): number {
  switch (input.family) {
    case 'aerospaceFighter':
      return 80;
    case 'conventionalFighter':
      return 160;
    case 'smallCraft':
      return input.primitive
        ? 80 / smallCraftPrimitiveFuelFactor(input.originalBuildYear)
        : 80;
    case 'dropShip': {
      const base = dropshipBaseFuelPointsPerTon(input.tonnage);
      return input.primitive
        ? base / dropshipPrimitiveFuelFactor(input.originalBuildYear)
        : base;
    }
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation': {
      const base = capitalBaseFuelPointsPerTon(input.tonnage);
      return input.primitive
        ? base / capitalPrimitiveFuelFactor(input.originalBuildYear)
        : base;
    }
  }
}

/**
 * Pinned MegaMek verifier fuel weight (`getWeightFuel`).
 * MegaMek 48fcb2f64:
 * - Base tonnage: Aero.java:1091-1095 (`Math.round(2 * fuel / ppt) / 2`)
 * - TestAero: TestAero.java:543-545 (no pump surcharge)
 * - TestSmallCraft: TestSmallCraft.java:389-392 (`ceil(fuelTons * 1.02, HALF_TON)`)
 * - TestAdvancedAerospace: TestAdvancedAerospace.java:441-445 (`fuelTons + nextTon(fuelTons * 0.02)`)
 */
export function aerospaceFuelWeight(input: AerospaceFuelInput): number {
  const ppt = aerospaceFuelPointsPerTon(input);
  const fuelTons = Math.round((2 * input.fuelPoints) / ppt) / 2;
  switch (input.family) {
    case 'aerospaceFighter':
    case 'conventionalFighter':
      return fuelTons;
    case 'smallCraft':
    case 'dropShip':
      return ceilToHalfTon(fuelTons * 1.02);
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation':
      return fuelTons + ceilComponentTons(fuelTons * 0.02, 'ton');
  }
}
