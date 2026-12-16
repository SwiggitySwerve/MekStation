/**
 * Aerospace Construction Validation Rules (VAL-AERO-*)
 *
 * Implements the VAL-AERO-* rule group registered in the validation registry.
 * Each rule returns a ValidationError[] — empty means the unit is legal.
 *
 * Rules:
 *   VAL-AERO-TONNAGE     — tonnage within sub-type range
 *   VAL-AERO-THRUST      — engine type legal for sub-type; safeThrust ≤ cap
 *   VAL-AERO-SI          — structural integrity within class max
 *   VAL-AERO-FUEL        — fuel tonnage ≥ minimum for sub-type
 *   VAL-AERO-ARC-MAX     — per-arc armor ≤ arc maximum
 *   VAL-AERO-CREW        — small craft has crew quarters
 *   VAL-AERO-WING-HEAVY  — wing heavy-weapon tons ≤ floor(tonnage/10) per wing
 *   VAL-AERO-BOMB-BAY    — small-craft bomb-bay tonnage ≤ floor(tonnage/2)
 *
 * @spec openspec/changes/add-aerospace-construction/specs/aerospace-unit-system/spec.md
 * Requirement: Aerospace Construction Validation Rules
 */

// AerospaceValidationError lives in `./validationRules.types` to break the
// 3-way cycle with bombBays.ts and wingHeavyWeapons.ts. Re-exported below.
import {
  AEROSPACE_TONNAGE,
  CONVENTIONAL_FIGHTER_TONNAGE,
  SMALL_CRAFT_TONNAGE,
} from '@/services/construction/constructionConstants';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  formatTonnage,
  roundTonnage,
  tonnageDifference,
} from '@/utils/physical/tonnage';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { assessWeightCap } from '@/utils/validation/unitWeight';

import type {
  AerospaceEditorMassState,
  AerospaceEditorSourceOnlyFacts,
} from './editorMassTypes';
import type { AerospaceValidationError } from './validationRules.types';

import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '../../../types/unit/AerospaceInterfaces';
import { smallCraftArmor, type ISmallCraftArmorFacts } from './armor';
import {
  fighterArmor,
  maxArcArmorPoints,
  maxTotalArmorPoints,
} from './armorArcCalculations';
import { validateBombBays, type IBombBay } from './bombBays';
import { validateFixedWingSupportTonnage } from './fixedWingSupport';
import {
  resolveFwsEditorEngineCode,
  validateFixedWingSupportEditorFuel,
} from './fixedWingSupportFuel';
import {
  validateFixedWingSupportArcArmorTotals,
  validateFixedWingSupportEditorArmor,
} from './fixedWingSupportValidation';
import { minFuelTons } from './fuelCalculations';
import { isFwsArmorStatePatchwork } from './fwsArmorIdentity';
import { maxSI } from './siCalculations';
import {
  getMaxSafeThrust,
  isEngineLegalForSubType,
} from './thrustCalculations';
// ============================================================================
// Validation Error Shape
// ============================================================================
import {
  validateWingHeavyWeapons,
  type WingMountInput,
} from './wingHeavyWeapons';
export type { AerospaceValidationError };

// ============================================================================
// Tonnage Range Table
// ============================================================================

const TONNAGE_RANGE: Record<AerospaceSubType, { min: number; max: number }> = {
  [AerospaceSubType.AEROSPACE_FIGHTER]: AEROSPACE_TONNAGE,
  [AerospaceSubType.CONVENTIONAL_FIGHTER]: CONVENTIONAL_FIGHTER_TONNAGE,
  [AerospaceSubType.SMALL_CRAFT]: SMALL_CRAFT_TONNAGE,
};

// ============================================================================
// Individual Rule Functions
// ============================================================================

/**
 * VAL-AERO-TONNAGE: tonnage must be within the sub-type range.
 */
export function validateTonnage(
  tonnage: number,
  subType: AerospaceSubType,
): AerospaceValidationError[] {
  const { min, max } = TONNAGE_RANGE[subType];
  if (!Number.isFinite(tonnage)) {
    return [
      {
        ruleId: 'VAL-AERO-TONNAGE',
        message: `${subType} tonnage is unavailable (must be ${min}–${max} tons)`,
      },
    ];
  }
  if (tonnage < min || tonnage > max) {
    return [
      {
        ruleId: 'VAL-AERO-TONNAGE',
        message: `${subType} tonnage must be ${min}–${max} tons; got ${formatTonnage(tonnage)}t`,
      },
    ];
  }
  return [];
}

/** TestSmallCraft accepts light escape craft and zero-thrust life boats.
 * The editor's 100-ton starting configuration is not a native validity floor.
 */
export function validateSmallCraftSourceLimits(unit: {
  tonnage: number;
  movement: { safeThrust: number };
  structuralIntegrity: number;
}): string[] {
  const errors: string[] = [];
  if (unit.tonnage > SMALL_CRAFT_TONNAGE.max) {
    errors.push(
      `Small craft tonnage cannot exceed ${SMALL_CRAFT_TONNAGE.max} tons`,
    );
  }
  if (unit.movement.safeThrust < 0)
    errors.push('Small craft cannot have negative safe thrust');
  if (unit.structuralIntegrity < 1)
    errors.push('Small craft must have at least 1 SI');
  return errors;
}

/**
 * VAL-AERO-THRUST: engine type must be legal for sub-type,
 * and safeThrust must not exceed the class cap.
 */
export function validateThrust(
  engineType: AerospaceEngineType,
  safeThrust: number,
  subType: AerospaceSubType,
): AerospaceValidationError[] {
  const errors: AerospaceValidationError[] = [];

  if (!isEngineLegalForSubType(engineType, subType)) {
    errors.push({
      ruleId: 'VAL-AERO-THRUST',
      message: `Engine type "${engineType}" is not legal for ${subType}`,
    });
  }

  const cap = getMaxSafeThrust(subType);
  if (safeThrust > cap) {
    errors.push({
      ruleId: 'VAL-AERO-THRUST',
      message: `Safe thrust ${safeThrust} exceeds class cap of ${cap} for ${subType}`,
    });
  }

  return errors;
}

/**
 * VAL-AERO-SI: structural integrity must not exceed the class maximum.
 */
export function validateSI(
  si: number,
  subType: AerospaceSubType,
): AerospaceValidationError[] {
  const max = maxSI(subType);
  if (si > max) {
    return [
      {
        ruleId: 'VAL-AERO-SI',
        message: `Structural integrity ${si} exceeds class max of ${max} for ${subType}`,
      },
    ];
  }
  return [];
}

/**
 * VAL-AERO-FUEL: fuel tonnage must meet the sub-type minimum.
 */
export function validateFuel(
  fuelTons: number,
  subType: AerospaceSubType,
): AerospaceValidationError[] {
  const min = minFuelTons(subType);
  const margin = tonnageDifference(fuelTons, min);
  if (!Number.isFinite(margin)) {
    return [
      {
        ruleId: 'VAL-AERO-FUEL',
        message: `Fuel tonnage is unavailable (minimum ${formatTonnage(min)}t for ${subType})`,
      },
    ];
  }
  if (margin < 0) {
    return [
      {
        ruleId: 'VAL-AERO-FUEL',
        message: `Fuel tonnage ${formatTonnage(fuelTons)}t is below minimum ${formatTonnage(min)}t for ${subType}`,
      },
    ];
  }
  return [];
}

function sumApplicableArcArmor(
  allocation: Partial<Record<AerospaceArc, number>>,
  tonnage: number,
  subType: AerospaceSubType,
): number {
  let total = 0;
  for (const [arcKey, points] of Object.entries(allocation) as [
    AerospaceArc,
    number | undefined,
  ][]) {
    if (points === undefined) continue;
    if (maxArcArmorPoints(arcKey, tonnage, subType) === 0) continue;
    total += points;
  }
  return total;
}

function armorOverAllocationError(
  total: number,
  availablePoints: number,
): AerospaceValidationError | null {
  if (Number.isFinite(availablePoints) && total > availablePoints) {
    return {
      ruleId: 'VAL-AERO-ARMOR-TOTAL',
      message: `Total armor ${total} exceeds available armor ${availablePoints}`,
    };
  }
  return null;
}

/**
 * VAL-AERO-ARC-MAX / VAL-AERO-ARMOR-TOTAL: validate fighter per-arc and total
 * armor against the pinned MegaMek `TestAero.correctArmor` (48fcb2f64:604-627)
 * ceiling (`floor(tonnage * 8)` ASF, `floor(tonnage * 1)` CF). Neither fighters
 * nor small craft have independent per-arc ratio caps; small-craft totals are
 * checked via `smallCraftArmor` in `validateAerospaceUnit`.
 */
export function validateArcArmor(
  allocation: Partial<Record<AerospaceArc, number>>,
  tonnage: number,
  subType: AerospaceSubType,
): AerospaceValidationError[] {
  const errors: AerospaceValidationError[] = [];
  const maxTotal = maxTotalArmorPoints(tonnage, subType);
  let total = 0;

  for (const [arcKey, points] of Object.entries(allocation) as [
    AerospaceArc,
    number,
  ][]) {
    if (points === undefined) continue;
    const arcCap = maxArcArmorPoints(arcKey, tonnage, subType);
    if (arcCap === 0) continue; // Inapplicable arc for this sub-type.
    total += points;
    const ceiling = arcCap ?? maxTotal;
    if (ceiling !== null && Number.isFinite(ceiling) && points > ceiling) {
      errors.push({
        ruleId: 'VAL-AERO-ARC-MAX',
        message: `Arc "${arcKey}" armor ${points} exceeds max ${ceiling} for ${tonnage}t ${subType}`,
      });
    }
  }

  if (maxTotal !== null && Number.isFinite(maxTotal) && total > maxTotal) {
    errors.push({
      ruleId: 'VAL-AERO-ARMOR-TOTAL',
      message: `Total armor ${total} exceeds max ${maxTotal} for ${tonnage}t ${subType}`,
    });
  }

  return errors;
}

/**
 * VAL-AERO-CREW: small craft must have crew quarters (quartersTons > 0).
 * No-op for ASF and CF.
 */
export function validateCrew(
  subType: AerospaceSubType,
  quartersTons: number,
  crewCount: number,
): AerospaceValidationError[] {
  if (subType !== AerospaceSubType.SMALL_CRAFT) return [];

  const errors: AerospaceValidationError[] = [];
  const roundedQuarters = roundTonnage(quartersTons);

  if (!Number.isFinite(roundedQuarters)) {
    errors.push({
      ruleId: 'VAL-AERO-CREW',
      message: 'Small craft crew quarters tonnage is unavailable',
    });
  } else if (roundedQuarters <= 0) {
    errors.push({
      ruleId: 'VAL-AERO-CREW',
      message: 'Small craft must allocate tonnage for crew quarters',
    });
  }

  if (!Number.isFinite(crewCount) || crewCount < 1) {
    errors.push({
      ruleId: 'VAL-AERO-CREW',
      message: 'Small craft must have at least 1 crew member',
    });
  }

  return errors;
}

// ============================================================================
// Registry
// ============================================================================

/** All registered VAL-AERO-* rule IDs. */
export const AERO_VALIDATION_RULE_IDS = [
  'VAL-AERO-TONNAGE',
  'VAL-AERO-THRUST',
  'VAL-AERO-SI',
  'VAL-AERO-FUEL',
  'VAL-AERO-ARC-MAX',
  'VAL-AERO-ARMOR-TOTAL',
  'VAL-AERO-CREW',
  'VAL-AERO-WING-HEAVY',
  'VAL-AERO-BOMB-BAY',
] as const;

export type AeroValidationRuleId = (typeof AERO_VALIDATION_RULE_IDS)[number];

// ============================================================================
// Full Validation Runner
// ============================================================================

export interface FixedWingSupportEditorInput {
  readonly state: AerospaceEditorMassState;
  readonly sourceOnly?: AerospaceEditorSourceOnlyFacts;
}

export interface FighterArmorValidationInput {
  readonly armorType: ArmorTypeEnum;
  readonly armorTonnage: number;
  /** Patchwork fighters skip uniform point-budget over-allocation (`TestEntity.java:1107`). */
  readonly isPatchwork?: boolean;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
}

export interface AerospaceValidationInput {
  readonly smallCraftArmor?: ISmallCraftArmorFacts & {
    readonly armorTonnage: number;
  };
  /**
   * Optional uniform Fighter (ASF / CF) paid armor budget for pinned MegaMek
   * `TestAero.correctArmor` -> `TestEntity.correctArmorOverAllocation`
   * (`TestAero.java:624`, `TestEntity.java:1106-1115,1148-1154`).
   */
  readonly fighterArmor?: FighterArmorValidationInput;
  /**
   * Optional live Fixed-Wing Support editor state (and unedited sourceOnly facts)
   * for fuel and armor validation through the native rule owners. When omitted
   * for `isFixedWingSupport`, FWS arc totals are still checked against
   * `TestSupportVehicle.maxArmorFactor` without fabricating missing armor facts.
   */
  readonly fixedWingSupport?: FixedWingSupportEditorInput;
  readonly isFixedWingSupport?: boolean;
  readonly tonnage: number;
  readonly subType: AerospaceSubType;
  readonly engineType: AerospaceEngineType;
  readonly safeThrust: number;
  readonly structuralIntegrity: number;
  readonly fuelTons: number | undefined;
  readonly arcArmor: Partial<Record<AerospaceArc, number>>;
  readonly quartersTons: number;
  readonly crewCount: number;
  /**
   * Optional wing-mounted equipment list (ASF / CF only).
   * When omitted, the wing-heavy rule contributes no errors.
   */
  readonly wingMounts?: ReadonlyArray<WingMountInput>;
  /**
   * Optional small-craft bomb bay list. When omitted, the bay rule
   * contributes no errors. Non-empty for ASF/CF triggers a sub-type error.
   */
  readonly bombBays?: ReadonlyArray<IBombBay>;
}

/**
 * Run all VAL-AERO-* rules against a unit configuration.
 * Returns a flat array of all violations. Wing-mount and bomb-bay rules
 * are evaluated only when the corresponding optional inputs are provided.
 */
export function validateAerospaceUnit(
  input: AerospaceValidationInput,
): AerospaceValidationError[] {
  const support = input.fixedWingSupport?.state;
  const errors: AerospaceValidationError[] = [
    ...(input.isFixedWingSupport
      ? validateFixedWingSupportTonnage(input.tonnage).map((message) => ({
          ruleId: 'VAL-AERO-TONNAGE',
          message,
        }))
      : validateTonnage(input.tonnage, input.subType)),
    ...validateThrust(input.engineType, input.safeThrust, input.subType),
    ...validateSI(input.structuralIntegrity, input.subType),
    ...(input.isFixedWingSupport
      ? validateFixedWingSupportEditorFuel({
          fuelPoints: support?.fuelPoints,
          fuelTons: input.fuelTons,
          engineType: input.engineType,
          engineCode: support ? resolveFwsEditorEngineCode(support) : undefined,
          equipment: support?.equipment,
          motionType: support?.motionType,
        })
      : validateFuel(input.fuelTons ?? Number.NaN, input.subType)),
    ...(input.isFixedWingSupport
      ? (input.fixedWingSupport
          ? validateFixedWingSupportEditorArmor(
              input.fixedWingSupport.state,
              input.fixedWingSupport.sourceOnly,
            )
          : validateFixedWingSupportArcArmorTotals(
              input.arcArmor,
              input.tonnage,
            )
        ).map((message) => ({
          ruleId: 'VAL-AERO-ARMOR-TOTAL',
          message,
        }))
      : validateArcArmor(input.arcArmor, input.tonnage, input.subType)),
    ...validateCrew(input.subType, input.quartersTons, input.crewCount),
  ];

  if (input.subType === AerospaceSubType.SMALL_CRAFT && input.smallCraftArmor) {
    const limits = smallCraftArmor(input.smallCraftArmor);
    const total = sumApplicableArcArmor(
      input.arcArmor,
      input.tonnage,
      input.subType,
    );
    // Pinned MegaMek 48fcb2f64 TestSmallCraft.java:514-528 compares armor
    // tonnage strictly against maxArmorWeight (0t cap valid when SI=0, no
    // whole-unit aero allowance).
    const armorWeight = assessWeightCap(
      input.smallCraftArmor.armorTonnage,
      limits.maximumTonnage,
    );
    if (armorWeight.overweight)
      errors.push({
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message:
          !Number.isFinite(armorWeight.allocated) ||
          !Number.isFinite(armorWeight.design)
            ? `Armor tonnage is unavailable (small-craft maximum ${formatTonnage(limits.maximumTonnage)}t)`
            : `Armor tonnage (${formatTonnage(armorWeight.allocated)}t) exceeds the small-craft maximum of ${formatTonnage(armorWeight.limit)}t`,
      });
    const overAllocation = armorOverAllocationError(
      total,
      limits.availablePoints,
    );
    if (overAllocation) errors.push(overAllocation);
  }

  // Pinned MegaMek 48fcb2f64 TestAero.java:624 -> TestEntity.java:1106-1115:
  // uniform ASF / CF allocated armor points must not exceed points purchased
  // by paid armorTonnage (patchwork fighters derive tonnage from points).
  if (
    !input.isFixedWingSupport &&
    input.subType !== AerospaceSubType.SMALL_CRAFT &&
    input.fighterArmor &&
    !input.fighterArmor.isPatchwork &&
    !isFwsArmorStatePatchwork({
      armorType: input.fighterArmor.armorType,
      armorTypeByArc: input.fighterArmor.armorTypeByArc,
    })
  ) {
    if (!isValidWeight(input.fighterArmor.armorTonnage)) {
      errors.push({
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message: 'Armor tonnage is unavailable',
      });
    } else {
      const limits = fighterArmor({
        tonnage: input.tonnage,
        conventional: input.subType === AerospaceSubType.CONVENTIONAL_FIGHTER,
        armorType: input.fighterArmor.armorType,
        armorTonnage: input.fighterArmor.armorTonnage,
      });
      const total = sumApplicableArcArmor(
        input.arcArmor,
        input.tonnage,
        input.subType,
      );
      const overAllocation = armorOverAllocationError(
        total,
        limits.availablePoints,
      );
      if (overAllocation) errors.push(overAllocation);
    }
  }

  if (input.wingMounts) {
    errors.push(
      ...validateWingHeavyWeapons(
        input.wingMounts,
        input.tonnage,
        input.subType,
      ),
    );
  }
  if (input.bombBays) {
    errors.push(
      ...validateBombBays(input.bombBays, input.tonnage, input.subType),
    );
  }
  return errors;
}
