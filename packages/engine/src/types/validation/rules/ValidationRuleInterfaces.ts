/**
 * Validation Rule Interfaces
 *
 * Defines the core validation rule system interfaces.
 */

/**
 * Validation rule category
 */
export enum ValidationCategory {
  WEIGHT = 'Weight',
  SLOTS = 'Slots',
  TECH_BASE = 'Tech Base',
  ERA = 'Era',
  CONSTRUCTION = 'Construction',
  EQUIPMENT = 'Equipment',
  MOVEMENT = 'Movement',
  ARMOR = 'Armor',
  HEAT = 'Heat',
}

/**
 * Validation options
 */
export interface IValidationOptions {
  /** Include only specific categories */
  readonly categories?: ValidationCategory[];
  /** Skip specific rule IDs */
  readonly skipRules?: string[];
  /** Maximum errors before stopping */
  readonly maxErrors?: number;
}
