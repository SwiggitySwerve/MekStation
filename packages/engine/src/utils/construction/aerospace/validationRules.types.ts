/**
 * Shared types for aerospace validation rules; a leaf module, so that
 * fixedWingSupportFuel.ts and validationRules.ts do not import each other.
 */

/** A single construction validation failure. */
export interface AerospaceValidationError {
  /** Stable rule identifier, e.g. "VAL-AERO-TONNAGE" */
  readonly ruleId: string;
  /** Human-readable description of the violation */
  readonly message: string;
}
