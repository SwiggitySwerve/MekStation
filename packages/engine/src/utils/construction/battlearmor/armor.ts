/**
 * Battle Armor Armor Utilities
 *
 * Enforces per-class armor caps and armor type restrictions.
 *
 * Requirement: Armor Points per Trooper
 */

import {
  type BAArmorType,
  type BAWeightClass,
  BA_ARMOR_TYPE_DATA,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';

export interface ArmorValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
}

/**
 * Validate armor point count and type legality for a weight class.
 *
 * Rules enforced:
 * - armorPoints <= class max (VAL-BA-ARMOR)
 * - armor type not in the class's forbidden list (VAL-BA-ARMOR)
 */
export function validateArmor(
  armorPoints: number,
  armorType: BAArmorType,
  weightClass: BAWeightClass,
): ArmorValidationResult {
  const errors: string[] = [];
  const limits = BA_WEIGHT_CLASS_LIMITS[weightClass];
  const typeData = BA_ARMOR_TYPE_DATA[armorType];

  if (armorPoints > limits.maxArmorPoints) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_ARMOR}: ${weightClass} class cap is ${limits.maxArmorPoints} armor points`,
    );
  }

  if (typeData.forbiddenClasses?.includes(weightClass)) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_ARMOR}: ${armorType} is not available for ${weightClass} class`,
    );
  }

  return { isValid: errors.length === 0, errors };
}
