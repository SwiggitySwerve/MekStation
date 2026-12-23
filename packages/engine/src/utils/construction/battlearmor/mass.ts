/**
 * Battle Armor Trooper Mass Calculator
 *
 * Aggregates all per-trooper mass contributions (armor, manipulators,
 * weapons, equipment) and validates the total against the weight class range.
 *
 * @spec openspec/changes/add-battlearmor-construction/specs/battle-armor-unit-system/spec.md
 * Requirement: Trooper Mass Validation
 */

import {
  BAArmorType,
  BAChassisType,
  BAManipulator,
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
  IBAEquipmentMount,
  IBAWeaponMount,
} from '@/types/unit/BattleArmorInterfaces';
import {
  assessWeightCap,
  type IUnitWeightAssessment,
} from '@/utils/validation/unitWeight';

import { armorMassKg } from './armor';
import { manipulatorMassKg } from './manipulators';
import { extraMPMassKg } from './movement';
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
  /**
   * Mass consumed by extra movement points beyond the free base 1 MP
   * (groundMP/jumpMP/umuMP — highest track billed, see `extraMPMassKg`).
   *
   * @spec openspec/changes/add-battlearmor-construction/tasks.md §4.5
   */
  readonly movementMass: number;
  /** Total trooper mass (kg) */
  readonly totalMass: number;
}

/**
 * Optional movement inputs for `computeTrooperMass`. Omitted values default
 * to 0 so existing callers that do not yet pass movement still compile.
 */
export interface TrooperMovementInputs {
  readonly groundMP?: number;
  readonly jumpMP?: number;
  readonly umuMP?: number;
  readonly weightClass?: BAWeightClass;
}

export interface TrooperMassInputs {
  readonly armorPoints: number;
  readonly armorType: BAArmorType;
  readonly chassisType: BAChassisType;
  readonly leftManipulator: BAManipulator;
  readonly rightManipulator: BAManipulator;
  readonly weapons: readonly IBAWeaponMount[];
  readonly equipment: readonly IBAEquipmentMount[];
  readonly movement?: TrooperMovementInputs;
}

export interface MassValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
  readonly breakdown: TrooperMassBreakdown;
}

/**
 * Compute the full per-trooper mass breakdown.
 *
 * Movement mass (extra MP beyond the free base 1 MP) is included when the
 * optional `movement` argument carries a `weightClass`. Omitting `movement`
 * keeps the legacy 5-field behaviour (movementMass = 0) for callers that
 * have not been migrated yet.
 *
 * @spec openspec/changes/add-battlearmor-construction/specs/battle-armor-unit-system/spec.md
 * Requirement: Trooper Mass Validation (and tasks §4.5 — extra MP mass cost)
 */
export function computeTrooperMass(
  input: TrooperMassInputs | number,
  ...legacy:
    | []
    | [
        armorType: BAArmorType,
        chassisType: BAChassisType,
        leftManipulator: BAManipulator,
        rightManipulator: BAManipulator,
        weapons: readonly IBAWeaponMount[],
        equipment: readonly IBAEquipmentMount[],
        movement?: TrooperMovementInputs,
      ]
): TrooperMassBreakdown {
  const [
    armorType,
    chassisType,
    leftManipulator,
    rightManipulator,
    weapons,
    equipment,
    movement,
  ] = legacy as [
    BAArmorType,
    BAChassisType,
    BAManipulator,
    BAManipulator,
    readonly IBAWeaponMount[],
    readonly IBAEquipmentMount[],
    TrooperMovementInputs | undefined,
  ];
  const massInput =
    typeof input !== 'number'
      ? input
      : {
          armorPoints: input,
          armorType,
          chassisType,
          leftManipulator,
          rightManipulator,
          weapons,
          equipment,
          movement,
        };

  const armorMass = armorMassKg(massInput.armorPoints, massInput.armorType);
  const manipulatorMass = manipulatorMassKg(
    massInput.chassisType,
    massInput.leftManipulator,
    massInput.rightManipulator,
  );
  const weaponMass = massInput.weapons.reduce((sum, w) => sum + w.massKg, 0);
  const equipmentMass = massInput.equipment.reduce(
    (sum, e) => sum + e.massKg,
    0,
  );

  const movementMass =
    massInput.movement?.weightClass !== undefined
      ? extraMPMassKg(
          massInput.movement.groundMP ?? 0,
          massInput.movement.jumpMP ?? 0,
          massInput.movement.umuMP ?? 0,
          massInput.movement.weightClass,
        )
      : 0;

  const totalMass =
    armorMass + manipulatorMass + weaponMass + equipmentMass + movementMass;

  return {
    armorMass,
    manipulatorMass,
    weaponMass,
    equipmentMass,
    movementMass,
    totalMass,
  };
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
