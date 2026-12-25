/**
 * Battle Armor Construction Interfaces
 *
 * Defines all types, enums, and interfaces required for Battle Armor
 * construction per the battle-armor-unit-system spec delta.
 */

import { TechBase } from '@/types/enums/TechBase';

// ============================================================================
// Weight Class
// ============================================================================

/**
 * Battle Armor weight class.
 * Governs mass range, armor cap, and movement limits per trooper.
 */
export enum BAWeightClass {
  PA_L = 'PA(L)',
  LIGHT = 'Light',
  MEDIUM = 'Medium',
  HEAVY = 'Heavy',
  ASSAULT = 'Assault',
}

/**
 * Per-weight-class mass range (kg per trooper).
 * Armor + weapons + equipment must fall in this band.
 */
export interface BAWeightClassLimits {
  /** Minimum trooper mass in kg (inclusive) */
  readonly minMassKg: number;
  /** Maximum trooper mass in kg (inclusive) */
  readonly maxMassKg: number;
  /** Maximum armor points per trooper */
  readonly maxArmorPoints: number;
  /** Ground MP cap */
  readonly maxGroundMP: number;
  /** Jump MP cap (0 = no jump allowed) */
  readonly maxJumpMP: number;
  /** VTOL movement permitted (PA(L), Light and Medium) */
  readonly vtolAllowed: boolean;
  /** UMU MP cap */
  readonly maxUmuMP: number;
}

/**
 * Weight-class limit table.
 * Mass ranges and armor caps follow pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `EntityWeightClass.java:77` (`BAWeightLimits = { 0.4, 0.75, 1, 1.5, 2 }` t)
 * - `BattleArmor.java:1592-1600` (`getMaximumArmorPoints`: 2 / 6 / 10 / 14 / 18)
 * - `TestBattleArmor.java:576-588` (`correctArmor`)
 * - `TestBattleArmor.java:366-372` (`maxVtolMP`: no VTOL above Medium)
 */
export const BA_WEIGHT_CLASS_LIMITS: Readonly<
  Record<BAWeightClass, BAWeightClassLimits>
> = {
  [BAWeightClass.PA_L]: {
    minMassKg: 80,
    maxMassKg: 400,
    maxArmorPoints: 2,
    maxGroundMP: 3,
    maxJumpMP: 3,
    vtolAllowed: true,
    maxUmuMP: 3,
  },
  [BAWeightClass.LIGHT]: {
    minMassKg: 401,
    maxMassKg: 750,
    maxArmorPoints: 6,
    maxGroundMP: 3,
    maxJumpMP: 3,
    vtolAllowed: true,
    maxUmuMP: 3,
  },
  [BAWeightClass.MEDIUM]: {
    minMassKg: 751,
    maxMassKg: 1000,
    maxArmorPoints: 10,
    maxGroundMP: 2,
    maxJumpMP: 3,
    vtolAllowed: true,
    maxUmuMP: 3,
  },
  [BAWeightClass.HEAVY]: {
    minMassKg: 1001,
    maxMassKg: 1500,
    maxArmorPoints: 14,
    maxGroundMP: 2,
    maxJumpMP: 2,
    vtolAllowed: false,
    maxUmuMP: 3,
  },
  [BAWeightClass.ASSAULT]: {
    minMassKg: 1501,
    maxMassKg: 2000,
    maxArmorPoints: 18,
    maxGroundMP: 1,
    maxJumpMP: 0,
    vtolAllowed: false,
    maxUmuMP: 3,
  },
};

// ============================================================================
// Armor
// ============================================================================

/**
 * Battle Armor armor type.
 */
export enum BAArmorType {
  STANDARD = 'Standard BA',
  STEALTH_BASIC = 'Stealth (Basic)',
  STEALTH_IMPROVED = 'Stealth (Improved)',
  STEALTH_PROTOTYPE = 'Stealth (Prototype)',
  MIMETIC = 'Mimetic',
  REACTIVE = 'Reactive',
  REFLECTIVE = 'Reflective',
  FIRE_RESISTANT = 'Fire-Resistant',
}

/**
 * Per-armor-type metadata for BA construction.
 */
export interface BAArmorTypeData {
  /** Armor types only valid on certain weight classes (undefined = any) */
  readonly forbiddenClasses?: readonly BAWeightClass[];
}

/**
 * Armor type catalog.
 * Mimetic is not available on Heavy or Assault per standard rules.
 */
export const BA_ARMOR_TYPE_DATA: Readonly<
  Record<BAArmorType, BAArmorTypeData>
> = {
  [BAArmorType.STANDARD]: {},
  [BAArmorType.STEALTH_BASIC]: {},
  [BAArmorType.STEALTH_IMPROVED]: {},
  [BAArmorType.STEALTH_PROTOTYPE]: {},
  [BAArmorType.MIMETIC]: {
    forbiddenClasses: [BAWeightClass.HEAVY, BAWeightClass.ASSAULT],
  },
  [BAArmorType.REACTIVE]: {},
  [BAArmorType.REFLECTIVE]: {},
  [BAArmorType.FIRE_RESISTANT]: {},
};

// ============================================================================
// Manipulators
// ============================================================================

/**
 * Battle Armor manipulator type.
 * Applies per arm on Biped chassis; Quad has no manipulators.
 */
export enum BAManipulator {
  NONE = 'None',
  BASIC_CLAW = 'Basic Claw',
  BATTLE_CLAW = 'Battle Claw',
  VIBRO_CLAW = 'Vibro Claw',
  HEAVY_CLAW = 'Heavy Claw',
  MINE_CLEARANCE = 'Mine Clearance',
  CARGO_LIFTER = 'Cargo Lifter',
  INDUSTRIAL_DRILL = 'Industrial Drill',
  MAGNET = 'Magnet',
}

// ============================================================================
// Squad Composition
// ============================================================================

/**
 * Squad tech-base defaults.
 * IS defaults to 4 troopers; Clan defaults to 5 (Elemental Point).
 */
export function defaultSquadSize(techBase: TechBase): number {
  return techBase === TechBase.CLAN ? 5 : 4;
}

/**
 * Minimum and maximum legal squad sizes.
 * Sizes outside 4 (IS) / 5 (Clan) generate warnings, not errors.
 */
export const BA_SQUAD_SIZE_MIN = 1;
export const BA_SQUAD_SIZE_MAX = 6;

// ============================================================================
// Construction validation error codes
// ============================================================================

/**
 * Validation rule identifiers for the BA construction pipeline.
 */
export const BA_VALIDATION_RULES = {
  VAL_BA_CLASS: 'VAL-BA-CLASS',
  VAL_BA_ARMOR: 'VAL-BA-ARMOR',
  VAL_BA_MP: 'VAL-BA-MP',
  VAL_BA_SQUAD: 'VAL-BA-SQUAD',
} as const;
