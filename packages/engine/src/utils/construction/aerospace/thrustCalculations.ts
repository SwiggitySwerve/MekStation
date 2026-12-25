/**
 * Aerospace Thrust Calculations
 *
 * Derives Safe Thrust and Max Thrust from engine rating and tonnage.
 * Max thrust is ceil(safeThrust × 1.5), the upward-rounded run MP of pinned
 * MegaMek.
 *
 * Requirement: Aerospace Thrust Derivation
 */

import {
  AerospaceEngineType,
  AerospaceSubType,
} from '../../../types/unit/AerospaceInterfaces';

// ============================================================================
// Thrust Caps by Sub-Type and Tonnage
// ============================================================================

/**
 * Maximum safe thrust allowed per sub-type.
 * Lighter tonnage classes can achieve higher thrust but are still capped.
 * Values from TechManual aerospace construction tables.
 */
const THRUST_CAP_BY_SUBTYPE: Record<AerospaceSubType, number> = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: 12,
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: 12,
  [AerospaceSubType.SMALL_CRAFT]: 6,
};

// ============================================================================
// Engine Types Legal Per Sub-Type
// ============================================================================

/**
 * Engine types allowed for each aerospace sub-type.
 * Conventional fighters are restricted to ICE and FuelCell.
 */
const LEGAL_ENGINES_BY_SUBTYPE: Record<
  AerospaceSubType,
  ReadonlySet<AerospaceEngineType>
> = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: new Set([
    AerospaceEngineType.FUSION,
    AerospaceEngineType.XL,
    AerospaceEngineType.COMPACT_FUSION,
  ]),
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: new Set([
    AerospaceEngineType.ICE,
    AerospaceEngineType.FUEL_CELL,
  ]),
  [AerospaceSubType.SMALL_CRAFT]: new Set([
    AerospaceEngineType.FUSION,
    AerospaceEngineType.XL,
    AerospaceEngineType.COMPACT_FUSION,
    AerospaceEngineType.ICE,
    AerospaceEngineType.FUEL_CELL,
  ]),
};

// ============================================================================
// Thrust Derivation
// ============================================================================

/**
 * Calculate max thrust from safe thrust.
 * maxThrust = ceil(safeThrust × 1.5)
 *
 * MegaMek 48fcb2f64a1b Entity.java:4004-4016 (via Aero.java:1656-1658 when
 * airborne); MegaMekLab 62bf19360382 MovementView.java:295. Station-keeping
 * JumpShips and space stations have no safe thrust to round.
 */
export function calculateMaxThrust(safeThrust: number): number {
  return Math.ceil(safeThrust * 1.5);
}

// ============================================================================
// Engine Legality
// ============================================================================

/**
 * Return whether an engine type is legal for the given sub-type.
 * Used by VAL-AERO-THRUST.
 */
export function isEngineLegalForSubType(
  engineType: AerospaceEngineType,
  subType: AerospaceSubType,
): boolean {
  return LEGAL_ENGINES_BY_SUBTYPE[subType].has(engineType);
}

/**
 * Return the maximum legal safe thrust for a sub-type.
 */
export function getMaxSafeThrust(subType: AerospaceSubType): number {
  return THRUST_CAP_BY_SUBTYPE[subType];
}
