/**
 * Vehicle Engine Calculations
 *
 * Computes engine weight, validates engine rating, and enforces motion-type
 * engine exclusions per BattleTech TechManual rules for combat vehicles.
 *
 * Key rules:
 * - Engine rating subtracts suspension, then rounds upward to five
 * - Max engine rating for vehicles: 400
 * - ICE engine weight multiplier: 2.0 × fusion base weight
 * - Fusion/fission installed shielding: 1.5 × rounded engine weight
 * - Fission minimum before shielding: 5 tons
 * - Hover minimum installed engine weight: 20% of vehicle tonnage
 * - Fuel Cell multiplier: 1.2 × fusion base weight
 */

import {
  ENGINE_DEFINITIONS,
  EngineType,
  isFusionEngineType,
  VehicleOnlyEngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import {
  ceilToHalfTon,
  roundWeightToGrams,
} from '@/utils/physical/weightUtils';

import { getBaseEngineWeight } from '../engineCalculations';
import supportEngine from './supportEngine.json';
import supportSizeClass from './supportSizeClass.json';
import suspensionTable from './suspension.json';

// Maximum engine rating for combat vehicles (TechManual rule)
export const VEHICLE_MAX_ENGINE_RATING = 400;

/**
 * Non-fusion engines for engine classification and motion restrictions; the
 * table is owned by EngineType. Power-amplifier requirements are decided
 * separately by requiresPowerAmplifiers; fission is exempt there.
 */
export { NON_FUSION_ENGINE_TYPES } from '@/types/construction/EngineType';

/**
 * Check if an engine type is fusion-powered
 */
export function isVehicleFusionEngine(engineType: VehicleEngineType): boolean {
  return isFusionEngineType(engineType);
}

/** A single table is consumed by this owner and the Python BLK adapter. */
interface SuspensionRule {
  tiers: number[][];
  stepTons?: number;
  stepFactor?: number;
  navalExtension?: boolean;
}
const suspensionRules: Readonly<
  Partial<Record<GroundMotionType, SuspensionRule>>
> = suspensionTable;

/** MegaMek 48fcb2f64a1b Tank.java:1678-1773; combat vehicles only. */
export function computeSuspensionFactor(
  tonnage: number,
  motionType: GroundMotionType,
): number {
  const rule = suspensionRules[motionType];
  if (!rule) return 0;
  for (const [maximum, factor] of rule.tiers) {
    if (tonnage <= maximum) return factor;
  }
  const [maximum, factor] = rule.tiers[rule.tiers.length - 1];
  // Preserve the upstream naval extension literally, including its remainder.
  if (rule.navalExtension) {
    const navalFactor = Math.ceil(tonnage / 10);
    return navalFactor + (navalFactor % 5);
  }
  return rule.stepTons !== undefined && rule.stepFactor !== undefined
    ? factor + rule.stepFactor * Math.ceil((tonnage - maximum) / rule.stepTons)
    : factor;
}

/**
 * Combat engine rating; BLKTankFile.java:155-162 at the same pinned revision.
 * Fractional tonnage is truncated for propulsion, but not suspension lookup.
 * Tank callers with an explicit absent engine pass engineLess independently
 * of trailer identity; the store holds that absence as VehicleOnlyEngineType.NONE.
 */
export function computeEngineRating(
  tonnage: number,
  cruiseMP: number,
  motionType: GroundMotionType = GroundMotionType.TRACKED,
  engineLess = false,
): number {
  if (cruiseMP === 0 && engineLess) return 0;
  const required =
    Math.trunc(tonnage) * cruiseMP -
    computeSuspensionFactor(tonnage, motionType);
  return Math.ceil(Math.max(10, required) / 5) * 5;
}

/** Effective support rating: Java Engine.getRating(Entity), not stored sentinel 0. */
export function computeStoredVehicleEngineRating(
  tonnage: number,
  cruiseMP: number,
  motionType: GroundMotionType,
  supportVehicle: boolean,
  engineLess = false,
): number {
  return supportVehicle
    ? Math.min(supportEngine.maxRating, tonnage * cruiseMP)
    : computeEngineRating(tonnage, cruiseMP, motionType, engineLess);
}

/** Inverse movement derivation for the rating editor; rounding can admit surplus. */
export function computeCruiseMPFromRating(
  tonnage: number,
  rating: number,
  motionType: GroundMotionType,
  supportVehicle: boolean,
): number {
  if (rating === 0) return 0;
  return Math.floor(
    (rating +
      (supportVehicle ? 0 : computeSuspensionFactor(tonnage, motionType))) /
      (supportVehicle ? tonnage : Math.trunc(tonnage)),
  );
}

/**
 * Compute unmodified flank MP from cruise MP.
 *
 * MegaMek 48fcb2f64a1b Entity.java:4004-4016; Tank.java:1570-1575.
 * Boosters, damage and scenario movement modifiers are separate rules.
 */
export function computeFlankMP(cruiseMP: number): number {
  return Math.ceil(cruiseMP * 1.5);
}

/**
 * Context for installed combat-vehicle engine weight (not support vehicles).
 */
export interface CombatVehicleEngineContext {
  readonly tonnage: number;
  readonly motionType: GroundMotionType;
}

/**
 * Compute installed engine weight for a combat vehicle.
 *
 * Round the modified engine weight before shielding, then round again.
 * Support vehicles use a different engine formula and rounding standard.
 * @spec openspec/changes/establish-all-unit-data-parity/specs/vehicle-unit-system/spec.md
 * Source: MegaMek 48fcb2f64a1b Engine.getWeightEngine (Engine.java:396-450).
 */
export function computeVehicleEngineWeight(
  rating: number,
  engineType: VehicleEngineType | null,
  context: CombatVehicleEngineContext,
): number {
  // Explicit absence bypasses installed-engine tables, shielding and minima.
  if (engineType === null || engineType === VehicleOnlyEngineType.NONE)
    return 0;
  // The engine table has entries only at multiples of 5 (minimum 10); a
  // rating in between is looked up at the next entry up.
  const baseWeight = getBaseEngineWeight(
    Math.max(10, Math.ceil(rating / 5) * 5),
  );
  // Steam and battery have no case in Java's switch: unmodified, unshielded.
  const def = ENGINE_DEFINITIONS.find((entry) => entry.type === engineType);
  const modifiedWeight = baseWeight * (def?.weightMultiplier ?? 1);
  const unshieldedWeight = ceilToHalfTon(
    engineType === EngineType.FISSION
      ? Math.max(5, modifiedWeight)
      : modifiedWeight,
  );
  const installedWeight = ceilToHalfTon(
    def?.isFusion || engineType === EngineType.FISSION
      ? unshieldedWeight * 1.5
      : unshieldedWeight,
  );
  return context.motionType === GroundMotionType.HOVER
    ? Math.max(installedWeight, ceilToHalfTon(context.tonnage / 5))
    : installedWeight;
}

/** Engine.SV_ENGINE_RATINGS by TechRating index A-F (Engine.java:118-181). */
const SUPPORT_ENGINE_MULTIPLIERS: Readonly<
  Partial<Record<VehicleEngineType, readonly number[]>>
> = {
  [EngineType.ICE]: [0, 3, 2, 1.5, 1.3, 1],
  [EngineType.STANDARD]: [0, 0, 1.5, 1, 0.75, 0.5],
  [EngineType.FUEL_CELL]: [0, 0, 1.2, 1, 0.9, 0.7],
  [EngineType.FISSION]: [0, 0, 1.75, 1.5, 1.4, 1.3],
  [VehicleOnlyEngineType.NONE]: [0, 0, 0, 0, 0, 0],
  [VehicleOnlyEngineType.STEAM]: [4, 3.5, 3, 2.8, 2.6, 2.5],
  [VehicleOnlyEngineType.BATTERY]: [0, 0, 1.5, 1.2, 1, 0.8],
};

/** Fixed-wing support motion token for shared TestSupportVehicle tables. */
export const FIXED_WING_SUPPORT_MOTION = 'FixedWingSupport' as const;
export type SupportVehicleMotionKind =
  | GroundMotionType
  | typeof FIXED_WING_SUPPORT_MOTION;

/** Whether an engine type uses the TestSupportVehicle SV_ENGINE_RATINGS table. */
export function isSupportedSupportEngineType(
  engineType: VehicleEngineType,
): boolean {
  return Object.hasOwn(SUPPORT_ENGINE_MULTIPLIERS, engineType);
}

/**
 * Small, medium and large getBaseEngineValue: SupportTank.java:328-389,
 * SupportVTOL.java:122-131, and FixedWingSupport.java:326-334
 * (TestSupportVehicle.java:90-91 at 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */
const SUPPORT_BASE_ENGINE_VALUES: Readonly<
  Partial<Record<SupportVehicleMotionKind, readonly number[]>>
> = {
  [GroundMotionType.HOVER]: [0.0025, 0.004, 0.008],
  [GroundMotionType.NAVAL]: [0.004, 0.007, 0.007],
  [GroundMotionType.HYDROFOIL]: [0.004, 0.007, 0.007],
  [GroundMotionType.SUBMARINE]: [0.004, 0.007, 0.007],
  [GroundMotionType.TRACKED]: [0.006, 0.013, 0.025],
  [GroundMotionType.WHEELED]: [0.0025, 0.0075, 0.015],
  [GroundMotionType.WIGE]: [0.003, 0.005, 0.006],
  [GroundMotionType.RAIL]: [0.003, 0.004, 0.005],
  [GroundMotionType.MAGLEV]: [0.003, 0.004, 0.005],
  [GroundMotionType.VTOL]: [0.002, 0.0025, 0.004],
  [FIXED_WING_SUPPORT_MOTION]: [0.005, 0.01, 0.015],
};

/**
 * Heaviest medium support vehicle (EntityWeightClass.java:80-97). Heavier ones
 * are LargeSupportTank, or SuperHeavy VTOLs above 30 t (VTOL.java:729-731).
 * `supportSizeClass.json` holds the table and the small cut, so the Python BLK
 * converter (`blk_vehicle_converter.py:get_weight_class`) reads the same facts.
 */
const SUPPORT_MEDIUM_MAX_TONS: Readonly<
  Partial<Record<GroundMotionType, number>>
> = supportSizeClass.mediumMaxTons;

/** Whether `supportSizeClass.json` has a Medium ceiling for this movement mode. */
export function hasSupportVehicleSizeTable(motionType: string): boolean {
  return Object.hasOwn(SUPPORT_MEDIUM_MAX_TONS, motionType);
}

/**
 * The one owner of the support-vehicle size class (3.2-vd 4a-1 found-and-fixed:
 * the support handler and the crew rule read it too). MegaMek 48fcb2f64
 * EntityWeightClass.java: small is under 5 t (LESS_THAN_5, :76) and the medium
 * ceiling is per movement mode (:79-99), selected in getWeightClass(double,
 * Entity) for SupportTank / SupportVTOL (:333-391).
 */
export function isSmallSupportVehicle(tonnage: number): boolean {
  return tonnage < supportSizeClass.smallBelowTons;
}

/**
 * Heaviest medium fixed-wing support vehicle; heavier ones are Large Support
 * (EntityWeightClass.java:92-93 fixedWingSupportVehicleWeightLimits[13]).
 * Read by the aerospace weight class, the FWS editor limits and the FWS handler;
 * `blk_aerospace_converter.py:get_weight_class` reads the same JSON value.
 */
export const FIXED_WING_SUPPORT_MEDIUM_MAX_TONS: number =
  supportSizeClass.fixedWingMediumMaxTons;

/** EntityWeightClass.java:80-97; shared chassis/engine weight-class selection. */
export function getSupportVehicleSizeIndex(
  tonnage: number,
  motionType: SupportVehicleMotionKind,
): number {
  const mediumMax =
    motionType === FIXED_WING_SUPPORT_MOTION
      ? FIXED_WING_SUPPORT_MEDIUM_MAX_TONS
      : (SUPPORT_MEDIUM_MAX_TONS[motionType] ?? 300);
  return isSmallSupportVehicle(tonnage) ? 0 : tonnage > mediumMax ? 2 : 1;
}

const SUPPORT_SIZE_CLASSES = [
  SupportVehicleSizeClass.SMALL,
  SupportVehicleSizeClass.MEDIUM,
  SupportVehicleSizeClass.LARGE,
] as const;

/** The size class itself, from the same selection. */
export function getSupportVehicleSizeClass(
  tonnage: number,
  motionType: GroundMotionType,
): SupportVehicleSizeClass {
  return SUPPORT_SIZE_CLASSES[getSupportVehicleSizeIndex(tonnage, motionType)];
}

/** Shared large-support chassis classification for layout and editor projection. */
export function isLargeSupportVehicle(
  tonnage: number,
  motionType: GroundMotionType,
): boolean {
  return getSupportVehicleSizeIndex(tonnage, motionType) === 2;
}

/** D: MegaMekLab's new support vehicle (SVMainUI.java:307); engine follows. */
export const DEFAULT_SUPPORT_ENGINE_TECH_RATING = 3;

export interface SupportVehicleEngineContext extends CombatVehicleEngineContext {
  readonly cruiseMP: number;
  /** TechRating index, A = 0 to F = 5; omitted means the default D. */
  readonly engineTechRating?: number;
}

/** Installed engine facts shared by total and mounted-accessory consumers. */
export interface VehicleInstalledEngineState extends SupportVehicleEngineContext {
  readonly engineRating: number;
  readonly engineType: VehicleEngineType;
  readonly unitType?: UnitType;
}

export function computeVehicleInstalledEngineWeight(
  state: VehicleInstalledEngineState,
): number {
  return state.unitType === UnitType.SUPPORT_VEHICLE
    ? computeSupportVehicleEngineWeight(
        state.engineRating,
        state.engineType,
        state,
      )
    : computeVehicleEngineWeight(state.engineRating, state.engineType, state);
}

export type SupportVehicleEngineInputContext =
  | SupportVehicleEngineContext
  | (Omit<SupportVehicleEngineContext, 'motionType'> & {
      readonly motionType: typeof FIXED_WING_SUPPORT_MOTION;
    });

/**
 * Support-vehicle engine weight: Engine.getWeightEngine's support branch
 * (Engine.java:396-404, getWeight :453-474), rounded by RoundWeight.SV_ENGINE
 * (RoundWeight.java:70-76). Engines without a support multiplier fail
 * isValidEngine and fall through to the combat formula, as in Java.
 */
export function computeSupportVehicleEngineWeight(
  rating: number,
  engineType: VehicleEngineType,
  context: SupportVehicleEngineInputContext,
): number {
  const multipliers = SUPPORT_ENGINE_MULTIPLIERS[engineType];
  if (!multipliers) {
    const combatContext: CombatVehicleEngineContext =
      context.motionType === FIXED_WING_SUPPORT_MOTION
        ? { tonnage: context.tonnage, motionType: GroundMotionType.TRACKED }
        : context;
    return computeVehicleEngineWeight(rating, engineType, combatContext);
  }
  const { tonnage, motionType } = context;
  const techRating =
    context.engineTechRating ?? DEFAULT_SUPPORT_ENGINE_TECH_RATING;
  const small = isSmallSupportVehicle(tonnage);
  const train =
    motionType === GroundMotionType.RAIL ||
    motionType === GroundMotionType.MAGLEV;
  const mp = train ? Math.max(0, context.cruiseMP - 2) : context.cruiseMP;
  const baseValue =
    SUPPORT_BASE_ENGINE_VALUES[motionType]?.[
      getSupportVehicleSizeIndex(tonnage, motionType)
    ] ?? 0;
  let weight = baseValue * (4 + mp * mp) * multipliers[techRating] * tonnage;
  if (engineType === EngineType.STANDARD && techRating >= 3) {
    weight = Math.max(weight, 0.25);
  } else if (
    engineType === EngineType.STANDARD ||
    engineType === EngineType.FISSION
  ) {
    weight = Math.max(weight, 5);
  }
  if (motionType === GroundMotionType.HOVER) {
    weight = Math.max(weight, tonnage * 0.2);
  }
  // Small support vehicles use the kilogram standard; others truncate to the
  // gram, then take the nearest half ton.
  return small
    ? Math.round(weight * 1000) / 1000
    : Math.round((roundWeightToGrams(weight) / 1e6) * 2) / 2;
}

// =============================================================================
// Validation Result
// =============================================================================

export interface VehicleEngineValidationResult {
  isValid: boolean;
  errors: Array<{ ruleId: string; message: string }>;
  warnings: string[];
  engineRating: number;
  engineWeight: number;
  flankMP: number;
}

/**
 * Validate vehicle engine configuration and return computed values
 *
 * Emits VAL-VEHICLE-ENGINE errors for:
 * - Combat rating exceeds 400
 */
export function validateVehicleEngine(
  tonnage: number,
  cruiseMP: number,
  engineType: VehicleEngineType | null,
  motionType: GroundMotionType,
  context: Pick<
    VehicleInstalledEngineState,
    'unitType' | 'engineTechRating'
  > = {},
): VehicleEngineValidationResult {
  const errors: Array<{ ruleId: string; message: string }> = [];
  const warnings: string[] = [];
  const engineLess =
    engineType === null || engineType === VehicleOnlyEngineType.NONE;

  const support = context.unitType === UnitType.SUPPORT_VEHICLE;
  const engineRating = computeStoredVehicleEngineRating(
    tonnage,
    cruiseMP,
    motionType,
    support,
    engineLess,
  );
  const engineWeight = computeVehicleInstalledEngineWeight({
    ...context,
    tonnage,
    motionType,
    cruiseMP,
    engineRating,
    engineType: engineType ?? VehicleOnlyEngineType.NONE,
  });
  const flankMP = computeFlankMP(cruiseMP);

  if (engineLess && cruiseMP > 0) {
    errors.push({
      ruleId: 'VAL-VEHICLE-ENGINE',
      message: 'An absent engine (NONE) cannot provide positive cruise MP',
    });
  }

  // Rule: engine rating must not exceed 400 for combat vehicles
  if (!support && engineRating > VEHICLE_MAX_ENGINE_RATING) {
    errors.push({
      ruleId: 'VAL-VEHICLE-ENGINE',
      message: `Engine rating ${engineRating} exceeds maximum ${VEHICLE_MAX_ENGINE_RATING}`,
    });
  }

  // Warning: cruise MP of 1 is legal but very slow
  if (cruiseMP < 2) {
    warnings.push('Cruise MP of 1 is legal but results in a very slow vehicle');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    engineRating,
    engineWeight,
    flankMP,
  };
}
