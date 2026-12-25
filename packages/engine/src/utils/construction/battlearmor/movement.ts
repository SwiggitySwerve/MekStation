/**
 * Battle Armor Movement Utilities
 *
 * BV movement and MP caps by weight class.
 *
 * Requirement: Movement MP Caps by Class and Type
 */

import {
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';

// Java internal and lookup names, EquipmentTypeLookup.java:97-103 and
// MiscType.java:11906-12035 (pin 48fcb2f64).
const nameSet = (...names: string[]) =>
  new Set(names.map((name) => name.toLowerCase()));
const MYOMER_BOOSTER = nameSet(
  'CLBAMyomerBooster',
  'CLBAMB',
  'BAMyomerBooster',
);
const MECHANICAL_JUMP_BOOSTER = nameSet(
  'BAMechanicalJumpBooster',
  'ISMechanicalJumpBooster',
  'CLMechanicalJumpBooster',
);
const PARTIAL_WING = nameSet('BAPartialWing');
const JUMP_BOOSTER = nameSet(
  'BAJumpBooster',
  'ISBAJumpBooster',
  'CLBAJumpBooster',
);

/**
 * Movement for BA battle value: BattleArmor.java:446-567 under
 * MPCalculationSetting.BV_CALCULATION (no DWP or burden), with UMU MP from
 * the jumping MP of UMU suits (Infantry.java:301-308, BVCalculator.java:307-343).
 */
export function battleArmorBVMovement(input: {
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP?: number;
  readonly umuMotion: boolean;
  readonly weightClass: BAWeightClass;
  /** Native equipment names, without mount qualifiers. */
  readonly equipment: readonly string[];
}): { groundMP: number; jumpMP: number; umuMP: number } {
  const names = input.equipment.map((name) => name.toLowerCase());
  const has = (set: ReadonlySet<string>) => names.some((n) => set.has(n));
  const mechanicalBooster = has(MECHANICAL_JUMP_BOOSTER);
  const heavy =
    input.weightClass === BAWeightClass.HEAVY ||
    input.weightClass === BAWeightClass.ASSAULT;
  const groundMP =
    input.groundMP +
    (has(MYOMER_BOOSTER) ? (heavy ? 1 : 2) : mechanicalBooster ? 1 : 0);
  let jumpMP = input.umuMotion ? 0 : input.jumpMP;
  if (jumpMP === 0 && mechanicalBooster) jumpMP = 1;
  if (jumpMP > 0 && has(PARTIAL_WING)) jumpMP++;
  if (jumpMP > 0 && has(JUMP_BOOSTER)) jumpMP++;
  // The data model keeps a UMU suit's MP in jumpMP (BLK jumpingMP).
  const umuMP = input.umuMotion
    ? Math.max(input.umuMP ?? 0, input.jumpMP)
    : (input.umuMP ?? 0);
  return { groundMP, jumpMP, umuMP };
}

export interface MovementValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
}

/** VTOL movement requires PA(L), Light or Medium class. */
export function validateVtolClass(
  weightClass: BAWeightClass,
): MovementValidationResult {
  const errors = BA_WEIGHT_CLASS_LIMITS[weightClass].vtolAllowed
    ? []
    : [
        `${BA_VALIDATION_RULES.VAL_BA_MP}: VTOL movement requires PA(L), Light or Medium class`,
      ];
  return { isValid: errors.length === 0, errors };
}

/**
 * Validate ground MP against the weight-class cap.
 */
export function validateGroundMP(
  groundMP: number,
  weightClass: BAWeightClass,
): MovementValidationResult {
  const errors: string[] = [];
  const limits = BA_WEIGHT_CLASS_LIMITS[weightClass];

  if (groundMP > limits.maxGroundMP) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_MP}: ${weightClass} class ground MP cap is ${limits.maxGroundMP}`,
    );
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Validate jump MP against the weight-class cap.
 *
 * Assault class has maxJumpMP = 0, so any jump MP >= 1 fires the error.
 */
export function validateJumpMP(
  jumpMP: number,
  weightClass: BAWeightClass,
): MovementValidationResult {
  const errors: string[] = [];
  const limits = BA_WEIGHT_CLASS_LIMITS[weightClass];

  if (jumpMP > limits.maxJumpMP) {
    if (limits.maxJumpMP === 0) {
      errors.push(
        `${BA_VALIDATION_RULES.VAL_BA_MP}: Assault class cannot jump`,
      );
    } else {
      errors.push(
        `${BA_VALIDATION_RULES.VAL_BA_MP}: ${weightClass} class jump MP cap is ${limits.maxJumpMP}`,
      );
    }
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Validate UMU MP against the weight-class cap.
 */
export function validateUmuMP(
  umuMP: number,
  weightClass: BAWeightClass,
): MovementValidationResult {
  const errors: string[] = [];
  const limits = BA_WEIGHT_CLASS_LIMITS[weightClass];

  if (umuMP > limits.maxUmuMP) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_MP}: ${weightClass} class UMU MP cap is ${limits.maxUmuMP}`,
    );
  }

  return { isValid: errors.length === 0, errors };
}
