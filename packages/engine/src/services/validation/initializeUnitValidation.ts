/**
 * Unit Validation Initialization
 *
 * Registers all validation rules with the registry on startup.
 */

import { UnitType } from '../../types/unit/BattleMechInterfaces';
import { UnitCategory } from '../../types/validation/UnitValidationInterfaces';
import { BATTLEMECH_RULES } from './rules/battlemech/BattleMechRules';
import { EQUIPMENT_UNIT_TYPE_RULES } from './rules/equipment/EquipmentUnitTypeRules';
import { MECH_CATEGORY_RULES } from './rules/mech/MechCategoryRules';
// Import all rule sets
import { UNIVERSAL_VALIDATION_RULES } from './rules/universal/UniversalValidationRules';
import { getUnitValidationRegistry } from './UnitValidationRegistry';

/**
 * Flag to track if rules have been initialized
 */
let rulesInitialized = false;

/**
 * Initialize all validation rules
 *
 * This function should be called once at application startup.
 * It registers all universal, category, and unit-type-specific rules.
 */
export function initializeUnitValidationRules(): void {
  if (rulesInitialized) {
    return;
  }

  const registry = getUnitValidationRegistry();

  // Register universal rules (apply to ALL unit types)
  for (const rule of UNIVERSAL_VALIDATION_RULES) {
    registry.registerUniversalRule(rule);
  }

  // Register mech category rules
  for (const rule of MECH_CATEGORY_RULES) {
    registry.registerCategoryRule(UnitCategory.MECH, rule);
  }

  // Register BattleMech-specific rules (unit-type level)
  for (const rule of BATTLEMECH_RULES) {
    registry.registerUnitTypeRule(UnitType.BATTLEMECH, rule);
    registry.registerUnitTypeRule(UnitType.OMNIMECH, rule);
  }

  // Register equipment unit type rules (universal - applies to all unit types)
  // These validate equipment compatibility with unit types and locations
  for (const rule of EQUIPMENT_UNIT_TYPE_RULES) {
    registry.registerUniversalRule(rule);
  }

  rulesInitialized = true;
}

/**
 * Reset initialization (for testing)
 */
export function resetUnitValidationRules(): void {
  rulesInitialized = false;
  getUnitValidationRegistry().clear();
}

/**
 * Check if rules have been initialized
 */
export function areRulesInitialized(): boolean {
  return rulesInitialized;
}
