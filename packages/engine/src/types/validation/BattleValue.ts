/**
 * Battle Value System Types
 *
 * Defines BV calculation types and interfaces.
 */

import { entryAt, itemAt } from '@/utils/indexed';

import {
  type EngineType,
  getEngineSideTorsoSlots,
} from '../construction/EngineType';

/**
 * Armor type BV multipliers
 * MegaMek 48fcb2f64 BVCalculator.java:1489-1497
 */
const ARMOR_BV_MULTIPLIERS: Record<string, number> = {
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
const STRUCTURE_BV_MULTIPLIERS: Record<string, number> = {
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
 */
export const GYRO_BV_MULTIPLIERS: Record<string, number> = {
  standard: 0.5,
  xl: 0.5,
  compact: 0.5,
  'heavy-duty': 1.0,
  superheavy: 0.5,
};

/**
 * Pilot skill BV multiplier matrix
 * 9×9 matrix: gunnery (0-8) × piloting (0-8)
 * Per MegaMek BVCalculator.java:1265-1274
 * Baseline (4/5): 1.0
 */
const PILOT_SKILL_MULTIPLIERS: number[][] = [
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
    ? entryAt(ARMOR_BV_MULTIPLIERS, name)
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
 */
export function getGyroBVMultiplier(gyroType: string): number {
  const normalized = gyroType.toLowerCase().replace(/_/g, '-');
  return GYRO_BV_MULTIPLIERS[normalized] ?? 0.5;
}

/**
 * Get engine BV multiplier by type, for structure calculation.
 * Per MegaMek Engine.getBVMultiplier() — based on side torso critical slots:
 *   6 crits → 0.25 (IS XXL)
 *   3 or more → 0.5  (IS XL)
 *   2 crits → 0.75 (IS Light, Clan XL)
 *   fewer → 1.0  (Standard, Compact, ICE, etc.)
 * Superheavy engines have half the side torso slots, rounded up.
 * Returns 1.0 (standard) if type not found.
 * Formula: structureBV = totalStructure × 1.5 × structureMultiplier × engineMultiplier
 */
export function getEngineBVMultiplier(
  engineType: EngineType,
  superheavy: boolean = false,
): number {
  const slots = getEngineSideTorsoSlots(engineType, superheavy);
  if (slots >= 6) return 0.25;
  if (slots >= 3) return 0.5;
  return slots === 2 ? 0.75 : 1;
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

  // A piloting value that is not a number has no column and gives NaN.
  return itemAt(PILOT_SKILL_MULTIPLIERS, g)[p] ?? Number.NaN;
}
