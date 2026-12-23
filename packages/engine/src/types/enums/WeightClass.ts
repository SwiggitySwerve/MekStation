/**
 * WeightClass - Mech weight classification enumeration
 * Defines the weight class categories for mechs.
 *
 * @spec core-enumerations/spec.md
 */

/**
 * Weight class categories for mechs.
 * Based on tonnage ranges.
 */
export enum WeightClass {
  /** Ultra-Light: 10-15 tons (ProtoMechs, not standard mechs) */
  ULTRALIGHT = 'Ultralight',

  /** Light: 20-35 tons (mechs), <=39t (vehicles), <=45t (aerospace/conv fighters) */
  LIGHT = 'Light',

  /** Medium: 40-55 tons (mechs), 40-59t (vehicles), 46-70t (aerospace/conv fighters) */
  MEDIUM = 'Medium',

  /** Heavy: 60-75 tons (mechs), 60-79t (vehicles), >70t (aerospace/conv fighters) */
  HEAVY = 'Heavy',

  /** Assault: 80-100 tons (mechs/vehicles; does not exist for aerospace fighters) */
  ASSAULT = 'Assault',

  /** Super Heavy: 105+ tons (mechs), >100t (combat vehicles) */
  SUPERHEAVY = 'Super Heavy',

  /** Small Craft: single weight class (EntityWeightClass.WEIGHT_SMALL_CRAFT = 6) */
  SMALL_CRAFT = 'Small Craft',

  /** Small DropShip: <=2,499 tons (EntityWeightClass.WEIGHT_SMALL_DROP = 7) */
  SMALL_DROPSHIP = 'Small DropShip',

  /** Medium DropShip: 2,500-9,999 tons (EntityWeightClass.WEIGHT_MEDIUM_DROP = 8) */
  MEDIUM_DROPSHIP = 'Medium DropShip',

  /** Large DropShip: >9,999 tons (EntityWeightClass.WEIGHT_LARGE_DROP = 9) */
  LARGE_DROPSHIP = 'Large DropShip',

  /** Small Capital Ship: JumpShip/WarShip/Space Station <=749,999 tons (WEIGHT_SMALL_WAR = 10) */
  SMALL_CAPITAL = 'Small Capital Ship',

  /** Large Capital Ship: JumpShip/WarShip/Space Station >749,999 tons (WEIGHT_LARGE_WAR = 11) */
  LARGE_CAPITAL = 'Large Capital Ship',

  /** Small Support Vehicle: <5 tons (EntityWeightClass.WEIGHT_SMALL_SUPPORT = 12) */
  SMALL_SUPPORT = 'Small Support Vehicle',

  /** Medium Support Vehicle: 5 tons up to mode ceiling (EntityWeightClass.WEIGHT_MEDIUM_SUPPORT = 13) */
  MEDIUM_SUPPORT = 'Medium Support Vehicle',

  /** Large Support Vehicle: above mode ceiling (EntityWeightClass.WEIGHT_LARGE_SUPPORT = 14) */
  LARGE_SUPPORT = 'Large Support Vehicle',
}

/**
 * Weight class range definition
 */
export interface WeightClassRange {
  readonly weightClass: WeightClass;
  readonly minTonnage: number;
  readonly maxTonnage: number;
}

/**
 * Standard mech weight class ranges
 */
export const WEIGHT_CLASS_RANGES: readonly WeightClassRange[] = Object.freeze([
  { weightClass: WeightClass.ULTRALIGHT, minTonnage: 10, maxTonnage: 15 },
  { weightClass: WeightClass.LIGHT, minTonnage: 20, maxTonnage: 35 },
  { weightClass: WeightClass.MEDIUM, minTonnage: 40, maxTonnage: 55 },
  { weightClass: WeightClass.HEAVY, minTonnage: 60, maxTonnage: 75 },
  { weightClass: WeightClass.ASSAULT, minTonnage: 80, maxTonnage: 100 },
  { weightClass: WeightClass.SUPERHEAVY, minTonnage: 105, maxTonnage: 200 },
]);

/**
 * Standard mech weight classes (excluding ultra-light and super-heavy)
 */
export const STANDARD_WEIGHT_CLASSES: readonly WeightClass[] = Object.freeze([
  WeightClass.LIGHT,
  WeightClass.MEDIUM,
  WeightClass.HEAVY,
  WeightClass.ASSAULT,
]);

/**
 * BattleMech weight classes (Ultralight through Super Heavy).
 * Use this for BattleMech-only filter dropdowns so aerospace/support classes
 * do not leak into mech-only lists.
 */
export const MECH_WEIGHT_CLASSES: readonly WeightClass[] = Object.freeze([
  WeightClass.ULTRALIGHT,
  WeightClass.LIGHT,
  WeightClass.MEDIUM,
  WeightClass.HEAVY,
  WeightClass.ASSAULT,
  WeightClass.SUPERHEAVY,
]);

/**
 * Get the weight class for a given tonnage
 */
export function getWeightClass(tonnage: number): WeightClass {
  for (const range of WEIGHT_CLASS_RANGES) {
    if (tonnage >= range.minTonnage && tonnage <= range.maxTonnage) {
      return range.weightClass;
    }
  }

  // Edge cases
  if (tonnage < 10) {
    return WeightClass.ULTRALIGHT;
  }
  return WeightClass.SUPERHEAVY;
}

/**
 * Get the tonnage range for a weight class
 */
export function getWeightClassRange(
  weightClass: WeightClass,
): WeightClassRange | undefined {
  return WEIGHT_CLASS_RANGES.find((range) => range.weightClass === weightClass);
}

/**
 * Check if a tonnage is valid for standard mechs (20-100 tons in 5-ton increments)
 */
export function isValidMechTonnage(tonnage: number): boolean {
  return tonnage >= 20 && tonnage <= 100 && tonnage % 5 === 0;
}

/**
 * Get all valid mech tonnages (20-100 in 5-ton increments)
 */
export function getValidMechTonnages(): number[] {
  const tonnages: number[] = [];
  for (let t = 20; t <= 100; t += 5) {
    tonnages.push(t);
  }
  return tonnages;
}
