import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { VehicleEngineType } from '@/types/construction/EngineType';
/**
 * Vehicle Construction Validation Pipeline
 *
 * Orchestrates all VAL-VEHICLE-* rules into a single validation pass.
 * Rule IDs registered here:
 *   VAL-VEHICLE-ENGINE    — engine rating legal, motion-type exclusions
 *   VAL-VEHICLE-TURRET    — turret mass rule + motion-type eligibility
 *   VAL-VEHICLE-ARMOR-LOC    - rotor and unavailable location limits
 *   VAL-VEHICLE-POWER-AMP    — power amps present when required
 *   VAL-VEHICLE-FIRE-CONTROL — Omni support base-chassis fire-control capacity
 *   VAL-VEHICLE-SOURCE       — the shared source rules (validateVehicleSourceRules)
 *   VAL-VEHICLE-WEIGHT       — total mass within tonnage (unitOverweightErrors)
 */
import type { IVehicleAllowanceSourceContext } from '@/types/unit/VehicleInterfaces';

import { VehicleOnlyEngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  isValidWeight,
  roundWeightToGrams,
} from '@/utils/physical/weightUtils';
import { nonPositiveTonnageErrors } from '@/utils/validation/unitTonnage';
import { unitOverweightErrors } from '@/utils/validation/unitWeight';

import { validateVehicleArmorLocations } from './armor';
import {
  computeVehicleControlsLiftWeights,
  type VehicleControlsLiftContext,
} from './controlsLift';
import { isSmallSupportVehicle, validateVehicleEngine } from './engine';
import { evaluateSupportFireControlAllowance } from './mountedWeight';
import { validatePowerAmplifiers } from './powerAmplifier';
import {
  getVehicleSourceIssues,
  type IVehicleArmorExcess,
  VehicleSourceField,
  type VehicleSourceRuleInput,
} from './sourceRules';
import {
  computeVehicleStructureWeight,
  hasSixSideVehicleHull,
  type VehicleStructureType,
} from './structure';
import { computeSupportTransportWeights } from './supportTransport';
import {
  computeSupportStructureWeight,
  type SupportStructureContext,
} from './supportWeight';
import {
  computeTurretWeight,
  computeVehicleTurretMechanismWeight,
  validateTurretEligibility,
  validateTurretWeight,
  type VehicleTurretMechanismContext,
  turretRoundsToKilogram,
} from './turret';
import { resolveVehicleChargedWeight } from './weightComposition';

// =============================================================================
// Registered Rule IDs
// =============================================================================

/** All VAL-VEHICLE-* rule IDs registered in this pipeline */
export const VEHICLE_VALIDATION_RULE_IDS = [
  'VAL-VEHICLE-ENGINE',
  'VAL-VEHICLE-TURRET',
  'VAL-VEHICLE-ARMOR-LOC',
  'VAL-VEHICLE-POWER-AMP',
  'VAL-VEHICLE-FIRE-CONTROL',
  'VAL-VEHICLE-SOURCE',
  'VAL-VEHICLE-WEIGHT',
] as const;

// =============================================================================
// Validation Input
// =============================================================================

export interface VehicleValidationInput
  extends VehicleControlsLiftContext, IVehicleAllowanceSourceContext {
  /** Completeness transported from the full weight composition, when supplied. */
  weightCalculationComplete?: boolean;
  /** Engine type */
  engineType: VehicleEngineType;
  /** Support engine TechRating index A-F; omitted retains the owner default D. */
  engineTechRating?: number;
  /** Support structural TechRating index A-F; omitted retains the owner default D. */
  structuralTechRating?: number;
  /** Mounted equipment IDs for support chassis-mod structure multipliers; falls back to sourceRules.equipment. */
  equipment?: SupportStructureContext['equipment'];
  /** Mounted transporters for support controls (quarters/seats); falls back to sourceRules.transporters. */
  transporters?: readonly string[];
  /** Unit tech base for shared support transport resolution. */
  techBase?: TechBase;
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
  /** Whether Basic or Advanced Fire Control is mounted; null while unresolved. */
  hasFireControl?: boolean | null;
  /** Total mounted weapon tonnage (`supportVee.getWeaponList()`); null while unresolved. */
  weaponWeight?: number | null;
  /** Precomputed Omni support fire-control allowance overload from mountedWeight, when supplied. */
  fireControlAllowanceOverloaded?: boolean | null;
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
  /** The source rule group spans several independent editable fields. */
  sourceField?: VehicleSourceField;
  armorExcess?: IVehicleArmorExcess;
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

type TurretValidationContext = Omit<
  VehicleTurretMechanismContext,
  'type' | 'equipmentWeight'
>;

function resolveTurretMechanism(
  type: TurretType,
  equipmentWeight: number | null,
  context: TurretValidationContext,
  kilograms: boolean,
) {
  const result = computeVehicleTurretMechanismWeight({
    ...context,
    type,
    equipmentWeight,
  });
  if (
    !kilograms ||
    context.isOmni ||
    type === TurretType.NONE ||
    equipmentWeight === null ||
    result.issues.length > 0
  )
    return result;
  // TestTank.java:198-203,858-865 (MegaMek 48fcb2f64a1b): small support
  // turrets (< 5 t) round up to the kilogram via the shared turret owner.
  const weight = computeTurretWeight(type, equipmentWeight, true);
  return Number.isFinite(weight)
    ? { ...result, weight }
    : {
        weight: null,
        allowanceOverloaded: null,
        issues: ['Rounded mechanism mass is nonfinite'],
      };
}

const formatKilogramMass = (tons: number): string =>
  `${roundWeightToGrams(tons) / 1000 || 0} kg`;

function validateTurretMechanismWeight(
  type: TurretType,
  equipmentWeight: number | null,
  currentTurretWeight: number | null,
  context: TurretValidationContext,
  kilograms: boolean,
  result: ReturnType<typeof resolveTurretMechanism>,
): VehicleValidationError[] {
  if (!kilograms)
    return validateTurretWeight(
      type,
      equipmentWeight,
      currentTurretWeight,
      context,
    );
  if (
    result.issues.length ||
    (type !== TurretType.NONE &&
      currentTurretWeight !== null &&
      !isValidWeight(currentTurretWeight))
  ) {
    return [
      {
        ruleId: 'VAL-VEHICLE-TURRET',
        message: `Turret mass is incomplete or invalid${result.issues.length ? `: ${result.issues.join('; ')}` : ''}`,
      },
    ];
  }
  // TestTank.java:198-203,858-865, TestSupportVehicle.java:841-855, Ceil.java:42,
  // RoundWeight.java:58,62-68,92-96,118-121 (MegaMek 48fcb2f64a1b): small support
  // (< 5 t) turret components use the native kg rule with gram truncation before
  // any two-decimal overall allocation balance.
  if (
    type !== TurretType.NONE &&
    result.weight !== null &&
    currentTurretWeight !== null &&
    roundWeightToGrams(currentTurretWeight) !==
      roundWeightToGrams(result.weight)
  ) {
    return [
      {
        ruleId: 'VAL-VEHICLE-TURRET',
        message: `Turret mechanism weight should be ${formatKilogramMass(result.weight)} — found ${formatKilogramMass(currentTurretWeight)}`,
      },
    ];
  }
  return [];
}

function computeVehicleMetadataWeights(
  input: VehicleValidationInput,
  engineWeight: number,
  isSupport: boolean,
): VehicleValidationResult['computedWeights'] {
  const controlsLift = computeVehicleControlsLiftWeights(input);
  if (!isSupport) {
    return {
      ...controlsLift,
      structure: computeVehicleStructureWeight(
        input.tonnage,
        input.structureType,
        input.motionType,
      ),
      engine: engineWeight,
    };
  }
  // TestSupportVehicle.java:90-121,258-294,539-545,756-796,818-839 &
  // TestEntity.java:1995-2003 (MegaMek 48fcb2f64a1b): support structure and
  // controls (quarters/seats) come from the shared support owners (lift stays 0).
  const transporters =
    input.transporters ?? input.sourceRules?.transporters ?? [];
  const isClan =
    input.techBase === TechBase.CLAN ||
    /^clan$/i.test(input.sourceRules?.techBase ?? '');
  let controls = Number.NaN;
  try {
    const transport = computeSupportTransportWeights(transporters, isClan);
    if (transport.unresolved.length === 0) controls = transport.controls;
  } catch {
    controls = Number.NaN;
  }
  return {
    controls,
    lift: controlsLift.lift,
    structure: computeSupportStructureWeight({
      tonnage: input.tonnage,
      motionType: input.motionType,
      structuralTechRating: input.structuralTechRating,
      equipment: input.equipment ?? input.sourceRules?.equipment ?? [],
    }),
    engine: engineWeight,
  };
}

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
  const isSupport = input.unitType === UnitType.SUPPORT_VEHICLE;
  const isSmallSupport = isSupport && isSmallSupportVehicle(input.tonnage);
  const primaryContext = {
    isOmni: input.isOmni,
    baseChassisWeight: input.baseChassisTurretWeight,
    isSupportVehicle: isSupport,
  };
  const secondaryContext = {
    ...primaryContext,
    baseChassisWeight: input.baseChassisSecondaryTurretWeight,
  };

  // Tonnage range and class-total armor are the shared source rules' (one
  // owner, 3.2-vd 4a-1); see `sourceRules` below.

  // ── VAL-VEHICLE-ENGINE ─────────────────────────────────────────────────
  const { tonnage, motionType, turretType, engineType } = input;
  const engineResult = validateVehicleEngine(
    tonnage,
    input.cruiseMP,
    engineType,
    motionType,
    { unitType: input.unitType, engineTechRating: input.engineTechRating },
  );
  // A combat vehicle's NONE engine is checked by the shared source rule.
  const sourceChecksEngine =
    input.sourceRules?.unitType === UnitType.VEHICLE &&
    engineType === VehicleOnlyEngineType.NONE;
  if (!sourceChecksEngine) errors.push(...engineResult.errors);
  warnings.push(...engineResult.warnings);

  // ── VAL-VEHICLE-TURRET (eligibility & weight rule) ────────────────────
  errors.push(
    ...validateTurretEligibility(turretType, motionType, tonnage).errors,
  );
  const primaryMechanism = resolveTurretMechanism(
    turretType,
    input.turretEquipmentWeight,
    primaryContext,
    isSmallSupport,
  );
  errors.push(
    ...validateTurretMechanismWeight(
      turretType,
      input.turretEquipmentWeight,
      input.turretStructureWeight,
      primaryContext,
      isSmallSupport,
      primaryMechanism,
    ),
  );
  const secondaryTurretType =
    input.secondaryTurretType ??
    (turretType === TurretType.DUAL ? TurretType.DUAL : TurretType.NONE);
  const secondaryToKilogram = turretRoundsToKilogram(
    VehicleLocation.TURRET_2,
    isSmallSupport,
  );
  const secondaryMechanism = resolveTurretMechanism(
    secondaryTurretType,
    input.secondaryTurretEquipmentWeight,
    secondaryContext,
    secondaryToKilogram,
  );
  errors.push(
    ...validateTurretMechanismWeight(
      secondaryTurretType,
      input.secondaryTurretEquipmentWeight,
      input.secondaryTurretStructureWeight,
      secondaryContext,
      secondaryToKilogram,
      secondaryMechanism,
    ).map((error) => ({ ...error, message: `Secondary: ${error.message}` })),
  );

  // ── VAL-VEHICLE-ARMOR-LOC ──────────────────────────────────────────────
  const hasTurret = turretType !== TurretType.NONE;
  const isVTOL = motionType === GroundMotionType.VTOL;
  errors.push(
    ...validateVehicleArmorLocations(
      tonnage,
      input.armorAllocation,
      hasTurret,
      isVTOL,
      {
        hasTurret,
        isVTOL,
        hasSecondaryTurret: secondaryTurretType !== TurretType.NONE,
        isSupport,
        motionType,
        isSuperheavy: hasSixSideVehicleHull({
          tonnage,
          motionType,
          isSupportVehicle: isSupport,
        }),
      },
    ),
  );

  // ── VAL-VEHICLE-POWER-AMP ─────────────────────────────────────────────
  const { energyWeaponWeight, powerAmpWeight } = input;
  const amplifierMassesComplete =
    energyWeaponWeight !== null &&
    isValidWeight(energyWeaponWeight) &&
    powerAmpWeight !== null &&
    isValidWeight(powerAmpWeight);
  // TestSupportVehicle.java:871-875 & TestTank.java:740-742 (MegaMek 48fcb2f64a1b):
  // small support vehicles (< 5 t) require 0 t power amplifiers.
  if (
    !isSmallSupport &&
    energyWeaponWeight !== null &&
    powerAmpWeight !== null &&
    amplifierMassesComplete
  ) {
    errors.push(
      ...validatePowerAmplifiers(
        input.engineType,
        energyWeaponWeight,
        powerAmpWeight,
      ).errors,
    );
  }
  // ── VAL-VEHICLE-FIRE-CONTROL ──────────────────────────────────────────
  // TestSupportVehicle.java:1144-1161 (MegaMek 48fcb2f64a1b): Omni support
  // vehicles with Basic or Advanced Fire Control check weaponWeight / 10.0 <= baseChassisFireConWeight.
  const fireControlAllowance = evaluateSupportFireControlAllowance({
    isSupportVehicle: isSupport,
    isOmni: input.isOmni,
    hasFireControl: input.hasFireControl,
    weaponWeight: input.weaponWeight,
    baseChassisFireConWeight: input.baseChassisFireConWeight,
    precomputedOverloaded: input.fireControlAllowanceOverloaded,
  });
  if (fireControlAllowance.issues.length > 0)
    errors.push({
      ruleId: 'VAL-VEHICLE-FIRE-CONTROL',
      message: `Fire control allowance is incomplete or invalid: ${fireControlAllowance.issues.join('; ')}`,
    });
  else if (fireControlAllowance.overloaded)
    errors.push({
      ruleId: 'VAL-VEHICLE-FIRE-CONTROL',
      message:
        'Omni configuration exceeds weapon capacity of base chassis fire control system.',
    });

  // The shared source rules (the Tank, VTOL and support handlers' owner) and
  // the shared total-mass rule, read from the same facts.
  const tonnageErrors = nonPositiveTonnageErrors(tonnage);
  if (tonnageErrors.length > 0) {
    for (const message of tonnageErrors)
      errors.push({
        ruleId: 'VAL-VEHICLE-SOURCE',
        sourceField: VehicleSourceField.TONNAGE,
        message,
      });
  } else if (input.sourceRules) {
    const source = getVehicleSourceIssues(input.sourceRules);
    for (const issue of source.errors)
      errors.push({ ruleId: 'VAL-VEHICLE-SOURCE', ...issue });
    warnings.push(...source.warnings);
  }
  if (input.totalWeight !== undefined && input.totalWeight !== null)
    for (const message of unitOverweightErrors(
      resolveVehicleChargedWeight(input.totalWeight, tonnage, input.unitType),
      tonnage,
      {
        unitType: input.unitType,
        isSupportVehicle: isSupport,
      },
    ))
      errors.push({ ruleId: 'VAL-VEHICLE-WEIGHT', message });

  // Computed weights for status bar display
  const computedWeights = computeVehicleMetadataWeights(
    input,
    engineResult.engineWeight,
    isSupport,
  );
  const turretMassValid = (type: TurretType, weight: number | null) =>
    type === TurretType.NONE || (weight !== null && isValidWeight(weight));
  const isComplete =
    input.weightCalculationComplete !== false &&
    input.totalWeight !== null &&
    (!isSupport ||
      (isValidWeight(computedWeights.structure) &&
        isValidWeight(computedWeights.controls))) &&
    primaryMechanism.weight !== null &&
    primaryMechanism.allowanceOverloaded !== null &&
    secondaryMechanism.weight !== null &&
    secondaryMechanism.allowanceOverloaded !== null &&
    fireControlAllowance.overloaded !== null &&
    turretMassValid(turretType, input.turretStructureWeight) &&
    turretMassValid(
      secondaryTurretType,
      input.secondaryTurretStructureWeight,
    ) &&
    amplifierMassesComplete;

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
