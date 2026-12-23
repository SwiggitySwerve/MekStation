/**
 * Battle Value System Types
 *
 * Defines BV calculation types and interfaces.
 *
 * @spec openspec/specs/battle-value-system/spec.md
 */

import { getTMMByUpperBound } from '@/constants/movement';

import { EngineType } from '../construction/EngineType';

/**
 * Battle Value calculation version
 */
export enum BVVersion {
  BV1 = 'BV1',
  BV2 = 'BV2',
}

/**
 * Speed factor lookup table for BV2 - indexed by TMM (Target Movement Modifier)
 * Per TechManual BV2 rules
 */
export const BV2_SPEED_FACTORS_BY_TMM: Record<number, number> = {
  0: 1.0,
  1: 1.1,
  2: 1.2,
  3: 1.3,
  4: 1.4,
  5: 1.5,
  6: 1.6,
  7: 1.7,
  8: 1.8,
  9: 1.9,
  10: 2.0,
};

/**
 * Calculate TMM from movement points
 * Per TechManual movement rules
 */
export function calculateTMM(runMP: number, jumpMP: number = 0): number {
  // Preserve the legacy raw-MP maximum, without the construction jump bonus.
  return getTMMByUpperBound(Math.max(runMP, jumpMP));
}

/**
 * Armor type BV multipliers
 * MegaMek 48fcb2f64 BVCalculator.java:1489-1497
 */
export const ARMOR_BV_MULTIPLIERS: Record<string, number> = {
  hardened: 2.0,
  reactive: 1.5,
  reflective: 1.5,
  'ballistic-reinforced': 1.5,
  'ferro-lamellor': 1.2,
  'anti-penetrative': 1.2,
  'heat-dissipating': 1.1,
  standard: 1.0,
};

/**
 * Structure type BV multipliers
 * Per MegaMek MekBVCalculator.java:88-123
 */
export const STRUCTURE_BV_MULTIPLIERS: Record<string, number> = {
  industrial: 0.5,
  composite: 0.5,
  'endo-composite': 1.0,
  reinforced: 2.0,
  standard: 1.0,
};

/**
 * Gyro type BV multipliers
 * Per MegaMek Mek.java:5589-5597
 * Formula: tonnage × gyro_multiplier
 *
 * @spec openspec/specs/superheavy-mech-system/spec.md
 */
export const GYRO_BV_MULTIPLIERS: Record<string, number> = {
  standard: 0.5,
  xl: 0.5,
  compact: 0.5,
  'heavy-duty': 1.0,
  superheavy: 0.5,
};

/**
 * Engine type BV multipliers for structure calculation
 * Per MegaMek Engine.getBVMultiplier() — based on side torso critical slots:
 *   6 crits → 0.25 (IS XXL)
 *   3 crits → 0.5  (IS XL)
 *   2 crits → 0.75 (IS Light, Clan XL)
 *   0 crits → 1.0  (Standard, Compact, ICE, etc.)
 * Formula: structureBV = totalStructure × 1.5 × structureMultiplier × engineMultiplier
 */
export const ENGINE_BV_MULTIPLIERS: Record<EngineType, number> = {
  [EngineType.STANDARD]: 1.0,
  [EngineType.XL_IS]: 0.5, // 3 side torso crits
  [EngineType.XL_CLAN]: 0.75, // 2 side torso crits
  [EngineType.LIGHT]: 0.75, // 2 side torso crits
  [EngineType.XXL]: 0.25, // 6 side torso crits (IS XXL)
  [EngineType.XXL_CLAN]: 0.5, // 4 side torso crits
  [EngineType.COMPACT]: 1.0, // 0 side torso crits
  [EngineType.ICE]: 1.0,
  [EngineType.FUEL_CELL]: 1.0,
  [EngineType.FISSION]: 1.0,
};

/**
 * Superheavy engine BV multipliers - reduced side-torso crits change the multiplier.
 * Per MegaMek Engine.getSideTorsoCriticalSlots() and Engine.getBVMultiplier():
 *   IS XL:   3 → 2 crits → 0.5 → 0.75
 *   Clan XL: 2 → 1 crit  → 0.75 → 1.0
 *   Light:   2 → 1 crit  → 0.75 → 1.0
 *   IS XXL:  6 → 3 crits → 0.25 → 0.5
 *
 * @spec openspec/specs/superheavy-mech-system/spec.md
 */
export const SUPERHEAVY_ENGINE_BV_MULTIPLIERS: Record<EngineType, number> = {
  [EngineType.STANDARD]: 1.0,
  [EngineType.XL_IS]: 0.75, // 2 side torso crits (reduced from 3)
  [EngineType.XL_CLAN]: 1.0, // 1 side torso crit (reduced from 2)
  [EngineType.LIGHT]: 1.0, // 1 side torso crit (reduced from 2)
  [EngineType.XXL]: 0.5, // 3 side torso crits (reduced from 6)
  [EngineType.XXL_CLAN]: 0.75, // 2 side torso crits (reduced from 4)
  [EngineType.COMPACT]: 1.0,
  [EngineType.ICE]: 1.0,
  [EngineType.FUEL_CELL]: 1.0,
  [EngineType.FISSION]: 1.0,
};

/**
 * Pilot skill BV multiplier matrix
 * 9×9 matrix: gunnery (0-8) × piloting (0-8)
 * Per MegaMek BVCalculator.java:1265-1274
 * Baseline (4/5): 1.0
 */
export const PILOT_SKILL_MULTIPLIERS: number[][] = [
  [2.42, 2.31, 2.21, 2.1, 1.93, 1.75, 1.68, 1.59, 1.5], // gunnery 0
  [2.21, 2.11, 2.02, 1.92, 1.76, 1.6, 1.54, 1.46, 1.38], // gunnery 1
  [1.93, 1.85, 1.76, 1.68, 1.54, 1.4, 1.35, 1.28, 1.21], // gunnery 2
  [1.66, 1.58, 1.51, 1.44, 1.32, 1.2, 1.16, 1.1, 1.04], // gunnery 3
  [1.38, 1.32, 1.26, 1.2, 1.1, 1.0, 0.95, 0.9, 0.85], // gunnery 4
  [1.31, 1.19, 1.13, 1.08, 0.99, 0.9, 0.86, 0.81, 0.77], // gunnery 5
  [1.24, 1.12, 1.07, 1.02, 0.94, 0.85, 0.81, 0.77, 0.72], // gunnery 6
  [1.17, 1.06, 1.01, 0.96, 0.88, 0.8, 0.76, 0.72, 0.68], // gunnery 7
  [1.1, 0.99, 0.95, 0.9, 0.83, 0.75, 0.71, 0.68, 0.64], // gunnery 8
];

const NATIVE_ARMOR_BV_KEYS: Readonly<Record<number, string>> = {
  2: 'reactive',
  3: 'reflective',
  4: 'hardened',
  10: 'commercial',
  16: 'ferro-lamellor',
  // T_ARMOR_STEALTH_VEHICLE (EquipmentType.java:107); BLK_ARMOR_CODES STEALTH.
  22: 'stealth',
  23: 'anti-penetrative',
  24: 'heat-dissipating',
  26: 'ballistic-reinforced',
};

/** Material, independent of its technology side. MegaMek 48fcb2f64
 * ArmorType.java:843-849,909-915 and EquipmentType.java:87-88 assign
 * the same armor code to both sides. Keep the original identity on the unit.
 */
export function getNativeArmorName(type: string | number): string {
  if (typeof type === 'number') return NATIVE_ARMOR_BV_KEYS[type] ?? 'standard';
  return type
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/^(reactive|reflective)(?:-clan| ?\(clan\))$/, '$1')
    .replace(/^anti-penetrative[ -]ablation$/, 'anti-penetrative');
}

/**
 * Get armor BV multiplier by type
 * Returns 1.0 (standard) if type not found
 */
export function getArmorBVMultiplier(armorType: string | number): number {
  const name = getNativeArmorName(armorType);
  return Object.hasOwn(ARMOR_BV_MULTIPLIERS, name)
    ? ARMOR_BV_MULTIPLIERS[name]
    : 1;
}

/**
 * Get structure BV multiplier by type
 * Returns 1.0 (standard) if type not found
 */
export function getStructureBVMultiplier(structureType: string): number {
  return STRUCTURE_BV_MULTIPLIERS[structureType.toLowerCase()] ?? 1.0;
}

/**
 * Get gyro BV multiplier by type.
 * Normalizes input key: lowercases and replaces underscores with hyphens
 * to handle both "HEAVY_DUTY" (JSON format) and "heavy-duty" (lookup key).
 * Returns 0.5 (standard) if type not found.
 *
 * @spec openspec/specs/superheavy-mech-system/spec.md
 */
export function getGyroBVMultiplier(gyroType: string): number {
  const normalized = gyroType.toLowerCase().replace(/_/g, '-');
  return GYRO_BV_MULTIPLIERS[normalized] ?? 0.5;
}

/**
 * Get engine BV multiplier by type.
 * For superheavy mechs, uses the reduced side-torso crit multipliers.
 * Returns 1.0 (standard) if type not found.
 *
 * @spec openspec/specs/superheavy-mech-system/spec.md
 */
export function getEngineBVMultiplier(
  engineType: EngineType,
  superheavy: boolean = false,
): number {
  if (superheavy) {
    return SUPERHEAVY_ENGINE_BV_MULTIPLIERS[engineType] ?? 1.0;
  }
  return ENGINE_BV_MULTIPLIERS[engineType] ?? 1.0;
}

/**
 * Calculate pilot skill BV modifier using full 9×9 matrix
 * Gunnery/Piloting of 4/5 is baseline (1.0 modifier)
 * Per MegaMek BVCalculator.java:1265-1274
 */
export function getPilotSkillModifier(
  gunnery: number,
  piloting: number,
): number {
  // Clamp values to valid range (0-8)
  const g = Math.max(0, Math.min(8, Math.floor(gunnery)));
  const p = Math.max(0, Math.min(8, Math.floor(piloting)));

  return PILOT_SKILL_MULTIPLIERS[g][p];
}

/**
 * Defensive BV components
 */
export interface DefensiveBVComponents {
  readonly armorBV: number;
  readonly structureBV: number;
  readonly defensiveModifier: number;
  readonly totalDefensiveBV: number;
}

/**
 * Offensive BV components
 */
export interface OffensiveBVComponents {
  readonly weaponsBV: number;
  readonly ammoBV: number;
  readonly heatAdjustment: number;
  readonly speedFactor: number;
  readonly totalOffensiveBV: number;
}

/**
 * BV modifiers
 */
export interface BVModifiers {
  readonly pilotSkillModifier: number;
  readonly c3Modifier: number;
  readonly targetingComputerModifier: number;
  readonly otherModifiers: number;
  readonly totalModifier: number;
}

/**
 * Complete BV breakdown
 */
export interface BVCalculation {
  readonly version: BVVersion;
  readonly defensive: DefensiveBVComponents;
  readonly offensive: OffensiveBVComponents;
  readonly modifiers: BVModifiers;
  readonly baseBV: number;
  readonly finalBV: number;
}

/**
 * Get defensive speed factor for BV2 calculation
 * Applied to (armor + structure + gyro)
 */
export function getDefensiveSpeedFactor(runMP: number, jumpMP: number): number {
  const tmm = calculateTMM(runMP, jumpMP);
  const cappedTMM = Math.min(10, Math.max(0, tmm));
  return BV2_SPEED_FACTORS_BY_TMM[cappedTMM] ?? 1.0;
}
