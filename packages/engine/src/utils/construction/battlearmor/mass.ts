/**
 * Battle Armor Trooper Mass Cap
 *
 * Validates the per-trooper mass total against the weight class cap.
 *
 * Requirement: Trooper Mass Validation
 */

import {
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import {
  assessWeightCap,
  type IUnitWeightAssessment,
} from '@/utils/validation/unitWeight';

import {
  toBAWeightClass,
  type BattleArmorWeightClassLabel,
} from './weightClass';

const KG_PER_TON = 1000;

export interface TrooperMassBreakdown {
  /** Armor mass (kg) */
  readonly armorMass: number;
  /** Manipulator mass (kg) */
  readonly manipulatorMass: number;
  /** Weapon mass (kg) */
  readonly weaponMass: number;
  /** Equipment mass (kg) */
  readonly equipmentMass: number;
  /** Mass of movement points beyond the first */
  readonly movementMass: number;
  /** Total trooper mass (kg) */
  readonly totalMass: number;
}

export interface MassValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
  readonly breakdown: TrooperMassBreakdown;
}

/**
 * Resolve the per-trooper class cap in kilograms (`EntityWeightClass.java:77,438-440`
 * at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`), or `NaN` when unknown.
 */
export function getBattleArmorMaxTrooperMassKg(
  weightClass: BattleArmorWeightClassLabel,
): number {
  const normalizedClass = toBAWeightClass(weightClass);
  return normalizedClass === undefined
    ? Number.NaN
    : BA_WEIGHT_CLASS_LIMITS[normalizedClass].maxMassKg;
}

/**
 * Assess per-trooper mass against the weight-class cap using MekStation's
 * shared whole-kg cap owner (`assessWeightCap(..., 'kilogram')`, strict excess,
 * no squad overweight allowance; fails closed on non-finite values).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `RoundWeight.java:84-88`, `TestEntity.java:997-1000,2069-2074` (kg standard)
 * - `EntityWeightClass.java:77,438-440` (`BAWeightLimits`)
 * - `BattleArmor.java:1200-1201` (`getTrooperWeight`)
 * - `TestBattleArmor.java:1050-1062` (per-trooper strict cap, no squad tolerance)
 */
export function assessTrooperMass(
  totalMassKg: number,
  weightClass: BattleArmorWeightClassLabel,
): IUnitWeightAssessment {
  const maxMassKg = getBattleArmorMaxTrooperMassKg(weightClass);
  return assessWeightCap(
    totalMassKg / KG_PER_TON,
    maxMassKg / KG_PER_TON,
    'kilogram',
  );
}

/**
 * Validate that the per-trooper mass falls within the weight class cap.
 *
 * Emits VAL-BA-CLASS when mass exceeds the class maximum (strict excess at
 * whole kilograms via `assessWeightCap(..., 'kilogram')`) or when the
 * measurement is non-finite. Preserves actual measured kilograms in diagnostics
 * and breakdown.
 */
export function validateTrooperMass(
  totalMassKg: number,
  weightClass: BattleArmorWeightClassLabel,
): MassValidationResult {
  const errors: string[] = [];
  const maxMassKg = getBattleArmorMaxTrooperMassKg(weightClass);
  const assessment = assessTrooperMass(totalMassKg, weightClass);

  if (
    !Number.isFinite(totalMassKg) ||
    !Number.isFinite(assessment.allocated) ||
    !Number.isFinite(assessment.design) ||
    totalMassKg <= 0
  ) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: ${weightClass} class trooper mass must be a positive finite number (got ${totalMassKg} kg)`,
    );
  } else if (assessment.overweight) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_CLASS}: ${weightClass} class trooper mass ${totalMassKg} kg exceeds maximum ${maxMassKg} kg`,
    );
  }

  // Placeholder breakdown — callers supply the full breakdown separately
  const breakdown: TrooperMassBreakdown = {
    armorMass: 0,
    manipulatorMass: 0,
    weaponMass: 0,
    equipmentMass: 0,
    movementMass: 0,
    totalMass: totalMassKg,
  };

  return { isValid: errors.length === 0, errors, breakdown };
}
