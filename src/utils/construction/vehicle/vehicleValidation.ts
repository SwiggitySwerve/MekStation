import type { VehicleEngineType } from '@/types/construction/EngineType';
import type { IVehicleTurretSourceContext } from '@/types/unit/VehicleInterfaces';
/**
 * Vehicle Construction Validation Pipeline
 *
 * Orchestrates all VAL-VEHICLE-* rules into a single validation pass.
 * Rule IDs registered here:
 *   VAL-VEHICLE-ENGINE    — engine rating legal, motion-type exclusions
 *   VAL-VEHICLE-TURRET    — turret mass rule + motion-type eligibility
 *   VAL-VEHICLE-ARMOR-LOC - rotor and unavailable location limits
 *   VAL-VEHICLE-POWER-AMP — power amps present when required
 *   VAL-VEHICLE-SOURCE    — the shared source rules (validateVehicleSourceRules)
 *   VAL-VEHICLE-WEIGHT    — total mass within tonnage (unitOverweightErrors)
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleOnlyEngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { nonPositiveTonnageErrors } from '@/utils/validation/unitTonnage';
import { unitOverweightErrors } from '@/utils/validation/unitWeight';

import { validateVehicleArmorLocations } from './armor';
import {
  computeVehicleControlsLiftWeights,
  type VehicleControlsLiftContext,
} from './controlsLift';
import { validateVehicleEngine } from './engine';
import { validatePowerAmplifiers } from './powerAmplifier';
import {
  validateVehicleSourceRules,
  type VehicleSourceRuleInput,
} from './sourceRules';
import {
  computeVehicleStructureWeight,
  hasSixSideVehicleHull,
  VehicleStructureType,
} from './structure';
import {
  computeVehicleTurretMechanismWeight,
  validateTurretEligibility,
  validateTurretWeight,
} from './turret';

// =============================================================================
// Registered Rule IDs
// =============================================================================

/** All VAL-VEHICLE-* rule IDs registered in this pipeline */
export const VEHICLE_VALIDATION_RULE_IDS = [
  'VAL-VEHICLE-ENGINE',
  'VAL-VEHICLE-TURRET',
  'VAL-VEHICLE-ARMOR-LOC',
  'VAL-VEHICLE-POWER-AMP',
  'VAL-VEHICLE-SOURCE',
  'VAL-VEHICLE-WEIGHT',
] as const;

export type VehicleValidationRuleId =
  (typeof VEHICLE_VALIDATION_RULE_IDS)[number];

// =============================================================================
// Validation Input
// =============================================================================

export interface VehicleValidationInput
  extends VehicleControlsLiftContext, IVehicleTurretSourceContext {
  /** Completeness transported from the full weight composition, when supplied. */
  weightCalculationComplete?: boolean;
  /** Engine type */
  engineType: VehicleEngineType;
  /** Support engine TechRating index A-F; omitted retains the owner default D. */
  engineTechRating?: number;
  /** Cruise MP */
  cruiseMP: number;
  /** Turret configuration */
  turretType: TurretType;
  /** Explicit secondary installation overrides the legacy Dual shorthand. */
  secondaryTurretType?: TurretType;
  /** Total weight of equipment in primary turret (tons) */
  turretEquipmentWeight: number | null;
  /** Current declared turret structure weight */
  turretStructureWeight: number | null;
  /** Total weight of equipment in secondary turret (tons, 0 if no dual) */
  secondaryTurretEquipmentWeight: number | null;
  /** Current declared secondary turret structure weight */
  secondaryTurretStructureWeight: number | null;
  /** Armor type */
  armorType: ArmorTypeEnum;
  /** Per-location armor allocation */
  armorAllocation: Record<string, number>;
  /** Total weight of energy weapons (tons) — for power amp check */
  energyWeaponWeight: number | null;
  /** Declared power amplifier weight */
  powerAmpWeight: number | null;
  /** Structure type */
  structureType: VehicleStructureType;
  /**
   * The design as the shared source-rule owner reads it (the handlers' rules,
   * 3.2-vd 4a-1); its errors report as VAL-VEHICLE-SOURCE.
   */
  sourceRules?: VehicleSourceRuleInput;
  /** Total mass for the shared overweight rule (VAL-VEHICLE-WEIGHT); null while unknown. */
  totalWeight?: number | null;
}

// =============================================================================
// Validation Output
// =============================================================================

export interface VehicleValidationError {
  ruleId: string;
  message: string;
}

export interface VehicleValidationResult {
  isValid: boolean;
  /** Unknown or invalid dependent mass prevents successful validation. */
  isComplete: boolean;
  errors: VehicleValidationError[];
  warnings: string[];
  /** Computed weights for display in the status bar */
  computedWeights: {
    structure: number;
    engine: number;
    controls: number;
    lift: number;
  };
}

// =============================================================================
// Validation Pipeline
// =============================================================================

/**
 * Run the full VAL-VEHICLE-* validation suite against a vehicle configuration.
 *
 * Returns a consolidated result with all errors and computed weights.
 */
export function validateVehicleConstruction(
  input: VehicleValidationInput,
): VehicleValidationResult {
  const errors: VehicleValidationError[] = [];
  const warnings: string[] = [];
  const primaryContext = {
    isOmni: input.isOmni,
    baseChassisWeight: input.baseChassisTurretWeight,
    isSupportVehicle: input.unitType === UnitType.SUPPORT_VEHICLE,
  };
  const secondaryContext = {
    ...primaryContext,
    baseChassisWeight: input.baseChassisSecondaryTurretWeight,
  };

  // Tonnage range and class-total armor are the shared source rules' (one
  // owner, 3.2-vd 4a-1); see `sourceRules` below.

  // ── VAL-VEHICLE-ENGINE ─────────────────────────────────────────────────
  const engineResult = validateVehicleEngine(
    input.tonnage,
    input.cruiseMP,
    input.engineType,
    input.motionType,
    { unitType: input.unitType, engineTechRating: input.engineTechRating },
  );
  // A combat vehicle's NONE engine is checked by the shared source rule.
  const sourceChecksEngine =
    input.sourceRules?.unitType === UnitType.VEHICLE &&
    input.engineType === VehicleOnlyEngineType.NONE;
  if (!sourceChecksEngine) for (const e of engineResult.errors) errors.push(e);
  warnings.push(...engineResult.warnings);

  // ── VAL-VEHICLE-TURRET (eligibility) ──────────────────────────────────
  const turretEligibility = validateTurretEligibility(
    input.turretType,
    input.motionType,
    input.tonnage,
  );
  for (const e of turretEligibility.errors) {
    errors.push(e);
  }

  // ── VAL-VEHICLE-TURRET (weight rule) ──────────────────────────────────
  const turretWeightErrors = validateTurretWeight(
    input.turretType,
    input.turretEquipmentWeight,
    input.turretStructureWeight,
    primaryContext,
  );
  for (const e of turretWeightErrors) {
    errors.push(e);
  }

  const secondaryTurretType =
    input.secondaryTurretType ??
    (input.turretType === TurretType.DUAL ? TurretType.DUAL : TurretType.NONE);
  const secondaryErrors = validateTurretWeight(
    secondaryTurretType,
    input.secondaryTurretEquipmentWeight,
    input.secondaryTurretStructureWeight,
    secondaryContext,
  );
  for (const error of secondaryErrors) {
    errors.push({ ...error, message: `Secondary: ${error.message}` });
  }

  // ── VAL-VEHICLE-ARMOR-LOC ──────────────────────────────────────────────
  const hasTurret = input.turretType !== TurretType.NONE;
  const isVTOL = input.motionType === GroundMotionType.VTOL;
  const armorLocErrors = validateVehicleArmorLocations(
    input.tonnage,
    input.armorAllocation,
    hasTurret,
    isVTOL,
    {
      hasTurret,
      isVTOL,
      hasSecondaryTurret: secondaryTurretType !== TurretType.NONE,
      isSupport: input.unitType === UnitType.SUPPORT_VEHICLE,
      motionType: input.motionType,
      isSuperheavy: hasSixSideVehicleHull({
        tonnage: input.tonnage,
        motionType: input.motionType,
        isSupportVehicle: input.unitType === UnitType.SUPPORT_VEHICLE,
      }),
    },
  );
  for (const e of armorLocErrors) {
    errors.push(e);
  }

  // ── VAL-VEHICLE-POWER-AMP ─────────────────────────────────────────────
  const amplifierMassesComplete = [
    input.energyWeaponWeight,
    input.powerAmpWeight,
  ].every((mass) => mass !== null && isValidWeight(mass));
  if (
    amplifierMassesComplete &&
    input.energyWeaponWeight !== null &&
    input.powerAmpWeight !== null
  ) {
    errors.push(
      ...validatePowerAmplifiers(
        input.engineType,
        input.energyWeaponWeight,
        input.powerAmpWeight,
      ).errors,
    );
  }
  // The shared source rules (the Tank, VTOL and support handlers' owner) and
  // the shared total-mass rule, read from the same facts.
  if (input.sourceRules) {
    for (const message of nonPositiveTonnageErrors(input.tonnage))
      errors.push({ ruleId: 'VAL-VEHICLE-SOURCE', message });
    const source = validateVehicleSourceRules(input.sourceRules);
    for (const message of source.errors)
      errors.push({ ruleId: 'VAL-VEHICLE-SOURCE', message });
    warnings.push(...source.warnings);
  }
  if (input.totalWeight !== undefined && input.totalWeight !== null)
    for (const message of unitOverweightErrors(
      input.totalWeight,
      input.tonnage,
    ))
      errors.push({ ruleId: 'VAL-VEHICLE-WEIGHT', message });

  const primaryMechanism = computeVehicleTurretMechanismWeight({
    ...primaryContext,
    type: input.turretType,
    equipmentWeight: input.turretEquipmentWeight,
  });
  const secondaryMechanism = computeVehicleTurretMechanismWeight({
    ...secondaryContext,
    type: secondaryTurretType,
    equipmentWeight: input.secondaryTurretEquipmentWeight,
  });
  const isComplete =
    input.weightCalculationComplete !== false &&
    primaryMechanism.weight !== null &&
    primaryMechanism.allowanceOverloaded !== null &&
    secondaryMechanism.weight !== null &&
    secondaryMechanism.allowanceOverloaded !== null &&
    (input.turretType === TurretType.NONE ||
      (input.turretStructureWeight !== null &&
        isValidWeight(input.turretStructureWeight))) &&
    (secondaryTurretType === TurretType.NONE ||
      (input.secondaryTurretStructureWeight !== null &&
        isValidWeight(input.secondaryTurretStructureWeight))) &&
    amplifierMassesComplete;

  // Computed weights for status bar display
  const computedWeights = {
    ...computeVehicleControlsLiftWeights(input),
    structure: computeVehicleStructureWeight(
      input.tonnage,
      input.structureType,
      input.motionType,
    ),
    engine: engineResult.engineWeight,
  };

  return {
    isValid: isComplete && errors.length === 0,
    isComplete,
    errors,
    warnings,
    computedWeights,
  };
}

export {
  validateVehicleCaseLocations,
  validateCombatVehicleEquipment,
  validateSupportVehicleEquipment,
} from './equipmentValidation';
export {
  validateVehicleSourceRules,
  type VehicleSourceRuleInput,
} from './sourceRules';
