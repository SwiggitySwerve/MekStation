/**
 * Damage Calculator
 * Shared logic for calculating damage percentages and unit status.
 */

import type { IUnitGameState } from '@/types/gameplay';

import { lostLocationsByName } from '@/utils/gameplay/torsoLoss';

// =============================================================================
// Types
// =============================================================================

/**
 * Unit combat status.
 */
export type UnitCombatStatus =
  | 'operational' // Fully functional
  | 'damaged' // Light damage (<25%)
  | 'heavy_damage' // Moderate damage (25-50%)
  | 'critical' // Severe damage (>50%)
  | 'crippled' // Near destruction (>75%)
  | 'destroyed'; // Unit destroyed

/**
 * Damage assessment for a unit.
 */
export interface IDamageAssessment {
  /** Total armor damage percentage (0-100) */
  readonly armorDamagePercent: number;
  /** Total structure damage percentage (0-100) */
  readonly structureDamagePercent: number;
  /** Combined damage percentage */
  readonly overallDamagePercent: number;
  /** Number of destroyed locations */
  readonly destroyedLocations: number;
  /** Number of destroyed components */
  readonly destroyedComponents: number;
  /** Current combat status */
  readonly status: UnitCombatStatus;
  /** Can the unit still fight effectively? */
  readonly combatEffective: boolean;
}

/**
 * Location damage state.
 */
export interface ILocationDamage {
  /** Location name */
  readonly location: string;
  /** Current armor */
  readonly armorCurrent: number;
  /** Maximum armor */
  readonly armorMax: number;
  /** Current structure */
  readonly structureCurrent: number;
  /** Maximum structure */
  readonly structureMax: number;
  /** Is location destroyed? */
  readonly isDestroyed: boolean;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Damage thresholds for status determination.
 */
const DAMAGE_THRESHOLDS = {
  /** Light damage threshold */
  DAMAGED: 0.25,
  /** Heavy damage threshold */
  HEAVY_DAMAGE: 0.5,
  /** Critical damage threshold */
  CRITICAL: 0.75,
  /** Crippled threshold */
  CRIPPLED: 0.9,
} as const;

/**
 * Standard BattleMech locations.
 */
export const MECH_LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
] as const;

function determineCombatStatus(
  destroyed: boolean,
  overallDamagePercent: number,
): UnitCombatStatus {
  if (destroyed) return 'destroyed';
  if (overallDamagePercent >= DAMAGE_THRESHOLDS.CRIPPLED * 100) {
    return 'crippled';
  }
  if (overallDamagePercent >= DAMAGE_THRESHOLDS.CRITICAL * 100) {
    return 'critical';
  }
  if (overallDamagePercent >= DAMAGE_THRESHOLDS.HEAVY_DAMAGE * 100) {
    return 'heavy_damage';
  }
  if (overallDamagePercent >= DAMAGE_THRESHOLDS.DAMAGED * 100) {
    return 'damaged';
  }
  return 'operational';
}

// =============================================================================
// Calculator Functions
// =============================================================================

/**
 * Calculate damage percentage for a unit.
 */
export function calculateDamagePercent(
  current: Record<string, number>,
  max: Record<string, number>,
): number {
  let totalCurrent = 0;
  let totalMax = 0;

  for (const location of Object.keys(max)) {
    totalMax += max[location] || 0;
    totalCurrent += current[location] ?? max[location] ?? 0;
  }

  if (totalMax === 0) return 0;

  const damagePercent = ((totalMax - totalCurrent) / totalMax) * 100;
  return Math.min(100, Math.max(0, damagePercent));
}

/**
 * Assess damage for a unit game state.
 */
export function assessUnitDamage(
  unit: IUnitGameState,
  maxArmor: Record<string, number>,
  maxStructure: Record<string, number>,
): IDamageAssessment {
  const armorDamagePercent = calculateDamagePercent(unit.armor, maxArmor);
  const structureDamagePercent = calculateDamagePercent(
    unit.structure,
    maxStructure,
  );

  // Overall damage weighted: structure damage is more severe
  const overallDamagePercent =
    armorDamagePercent * 0.3 + structureDamagePercent * 0.7;

  const destroyedLocations = lostLocationsByName(
    unit.destroyedLocations,
  ).length;
  const destroyedComponents = unit.destroyedEquipment.length;

  const status = determineCombatStatus(unit.destroyed, overallDamagePercent);

  // Combat effectiveness check
  const combatEffective =
    !unit.destroyed &&
    unit.pilotConscious &&
    status !== 'destroyed' &&
    status !== 'crippled';

  return {
    armorDamagePercent,
    structureDamagePercent,
    overallDamagePercent,
    destroyedLocations,
    destroyedComponents,
    status,
    combatEffective,
  };
}
