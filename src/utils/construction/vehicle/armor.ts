/**
 * Vehicle Armor Calculations
 *
 * Handles armor weight computation, per-location max enforcement, and
 * BAR (Barrier Armor Rating) support for support vehicles.
 *
 * Rules:
 * - No independent location cap except the VTOL rotor; separate class-total limits
 * - Combat vehicle armor types: Standard (16pts/t), FF (17.92pts/t), etc.
 * - Support vehicles use the BAR 2-10 weight-per-point table
 * - Body is not an armored allocation location
 */

import { encodeBlkArmorType } from '@/services/conversion/BlkArmorCodes';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  barRatingFromArmorCode,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import {
  BLK_DUAL_TURRET_ARMOR_LOCATIONS,
  BLK_SUPERHEAVY_ARMOR_LOCATIONS,
  BLK_VTOL_ARMOR_LOCATIONS,
} from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  ceilComponentTons,
  isValidWeight,
  roundWeightToGrams,
} from '@/utils/physical/weightUtils';

import {
  calculateArmorWeight,
  calculateArmorPoints,
} from '../armorCalculations/weight';
import {
  getMaxVehicleArmorForLocation,
  type IVehicleArmorProfile,
} from './armorLimits';
import { isSmallSupportVehicle } from './engine';

/** Only an absent source tag inherits the chassis side (BLKTankFile:291-298). */
export function resolveVehicleClanArmor(
  armorTechLevel: number | undefined,
  clanChassis: boolean,
): boolean {
  return armorTechLevel === undefined
    ? clanChassis
    : isClanTechLevel(armorTechLevel);
}

/**
 * The material's own rating when selecting armor or loading patchwork.
 * Uniform BLK imports instead preserve the explicit rating or its absence.
 * MegaMek 48fcb2f64 ArmorType.java:231,351,687-689, BLKFile.java:484-525.
 */
export function getSupportArmorBarRating(
  armor: ArmorTypeEnum | number,
): number {
  const code = typeof armor === 'number' ? armor : encodeBlkArmorType(armor);
  return (
    barRatingFromArmorCode(code) ??
    (code === encodeBlkArmorType(ArmorTypeEnum.COMMERCIAL) ? 5 : 10)
  );
}

/** Exclude armor belonging to turrets that are not installed. */
export function getInstalledArmorAllocation<T extends Record<string, number>>(
  allocation: T,
  hasTurret: boolean,
  hasSecondaryTurret: boolean,
): T {
  return {
    ...allocation,
    ...(hasTurret ? {} : { [VehicleLocation.TURRET]: 0 }),
    ...(hasSecondaryTurret ? {} : { [VehicleLocation.TURRET_2]: 0 }),
  };
}

/** Sum installed armor; preserve the legacy default of neither turret. */
export function getTotalVehicleArmor(
  allocation: Record<string, number>,
  hasTurret: boolean = false,
  hasSecondaryTurret: boolean = false,
): number {
  const installed = getInstalledArmorAllocation(
    allocation,
    hasTurret,
    hasSecondaryTurret,
  );
  const locations = new Set([
    ...BLK_DUAL_TURRET_ARMOR_LOCATIONS,
    ...BLK_SUPERHEAVY_ARMOR_LOCATIONS,
    ...BLK_VTOL_ARMOR_LOCATIONS,
  ]);
  return [...locations].reduce(
    (total, location) => total + (installed[location] || 0),
    0,
  );
}

// =============================================================================
// BAR Armor Table (ArmorType.java:1840-2100, TM p.134)
// =============================================================================

/**
 * Tons per armor point of BAR 2-10 support vehicle armor by armor tech rating
 * A-F (index 0-5); 0 where the BAR does not exist at that rating.
 */
const BAR_WEIGHT_PER_POINT: Record<number, readonly number[]> = {
  2: [0.04, 0.025, 0.016, 0.013, 0.012, 0.011],
  3: [0.06, 0.038, 0.024, 0.019, 0.017, 0.016],
  4: [0, 0.05, 0.032, 0.026, 0.023, 0.021],
  5: [0, 0.063, 0.04, 0.032, 0.028, 0.026],
  6: [0, 0, 0.048, 0.038, 0.034, 0.032],
  7: [0, 0, 0.056, 0.045, 0.04, 0.037],
  8: [0, 0, 0, 0.051, 0.045, 0.042],
  9: [0, 0, 0, 0.057, 0.051, 0.047],
  10: [0, 0, 0, 0.063, 0.056, 0.052],
};

export function getSupportVehicleBarRatings(): number[] {
  return Object.keys(BAR_WEIGHT_PER_POINT).map(Number);
}

/**
 * Armor tonnage of BAR support-vehicle armor points: the points' weight by
 * armor tech rating, rounded up to a kilogram (units under 5 t) or a half ton
 * (TestSupportVehicle armor weight; RoundWeight.java).
 */
export function getSupportVehicleBarArmorWeight(
  points: number,
  bar: number,
  armorTechRating: number,
  kilogramStandard: boolean,
): number {
  const perPoint = BAR_WEIGHT_PER_POINT[bar]?.[armorTechRating] ?? 0;
  return ceilComponentTons(
    points * perPoint,
    kilogramStandard ? 'kilogram' : 'half-ton',
  );
}

/**
 * Armor points the armor tonnage of a BAR support vehicle buys
 * (`TestEntity.getArmorPoints`, TestEntity.java:1148-1152): the points' weight
 * rounded up to a kilogram (units under 5 t) or a half ton, divided by the
 * weight per point, floored and capped by the armor limit. Division stays in
 * IEEE doubles as in Java, so 6 points of BAR 2 tech B (0.15 t / 0.025) are 5.
 */
export function getSupportVehicleBarArmorPoints(
  allocated: number,
  bar: number,
  armorTechRating: number,
  kilogramStandard: boolean,
  maxPoints: number,
): number {
  const weight = getSupportVehicleBarArmorWeight(
    allocated,
    bar,
    armorTechRating,
    kilogramStandard,
  );
  return computeSupportVehicleBarArmorPointsFromTonnage(
    weight,
    bar,
    armorTechRating,
    maxPoints,
  );
}

/** Preserve the mapper's established armor -> structural -> F fallback. */
export function resolveSupportVehicleArmorTechRating(
  armorTechRating?: number,
  structuralTechRating?: number,
): number {
  return armorTechRating ?? structuralTechRating ?? 5;
}

/** The same BAR table division, for an editor's explicit armor tonnage.
 * TestEntity.java:1148-1152 (48fcb2f6); source API rounding remains above. */
export function computeSupportVehicleBarArmorPointsFromTonnage(
  weight: number,
  bar: number,
  armorTechRating: number,
  maxPoints: number,
): number {
  const perPoint = BAR_WEIGHT_PER_POINT[bar]?.[armorTechRating] ?? 0;
  if (perPoint === 0) return 0; // Java: (int) NaN
  return Math.min(Math.floor(weight / perPoint), maxPoints);
}

// =============================================================================
// Armor Weight Calculation
// =============================================================================

/** Uniform armor uses the common points-per-ton owner (Entity.java:13160-13162). */
export function computeVehicleArmorWeight(
  totalArmorPoints: number,
  armorType: ArmorTypeEnum,
  supportTonnage?: number,
): number {
  // RoundWeight.java:62-68,92-96 (48fcb2f64). Only support vehicles
  // below the threshold switch to kilograms, including fixed-wing designs.
  const kilograms =
    supportTonnage !== undefined && isSmallSupportVehicle(supportTonnage);
  return calculateArmorWeight(
    totalArmorPoints,
    armorType,
    kilograms ? 'kilogram' : 'half-ton',
  );
}

export { calculateArmorPoints as computeVehicleArmorPoints };

export interface VehicleAllocatedArmorWeightInput {
  readonly unitType?: UnitType;
  readonly tonnage: number;
  readonly armorType?: ArmorTypeEnum;
  readonly usesBarArmor?: boolean;
  readonly barRating?: number | null;
  readonly barMaterialRating?: number;
  readonly armorTechRating?: number;
  readonly structuralTechRating?: number;
  readonly armorAllocation?: Readonly<Record<string, number>>;
  readonly turret?: unknown;
  readonly secondaryTurret?: unknown;
}

const VEHICLE_ARMOR_LOCATIONS: ReadonlySet<string> = new Set([
  ...BLK_DUAL_TURRET_ARMOR_LOCATIONS,
  ...BLK_SUPERHEAVY_ARMOR_LOCATIONS,
  ...BLK_VTOL_ARMOR_LOCATIONS,
]);

/**
 * Single owner for the native armor tonnage required by a vehicle's installed
 * allocated armor points (`Entity.getArmorWeight`, `Entity.java:13145-13164`
 * at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 *
 * Returns `undefined` (fail-closed abstain) for Patchwork armor, invalid or
 * disallowed support BAR configurations, contradictory BAR material on non-BAR
 * armor, non-positive tonnage, or missing/invalid armor allocation values.
 */
export function computeAllocatedVehicleArmorWeight(
  input: VehicleAllocatedArmorWeightInput,
): number | undefined {
  if (
    !Number.isFinite(input.tonnage) ||
    input.tonnage <= 0 ||
    input.armorType === undefined ||
    input.armorType === ArmorTypeEnum.PATCHWORK ||
    input.armorAllocation === undefined
  ) {
    return undefined;
  }

  const hasTurret = input.turret != null;
  const hasSecondaryTurret = input.secondaryTurret != null;
  const installed = getInstalledArmorAllocation(
    input.armorAllocation,
    hasTurret,
    hasSecondaryTurret,
  );
  for (const location of VEHICLE_ARMOR_LOCATIONS) {
    const value = installed[location];
    if (
      value !== undefined &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    ) {
      return undefined;
    }
  }

  const totalArmorPoints = getTotalVehicleArmor(
    input.armorAllocation,
    hasTurret,
    hasSecondaryTurret,
  );
  const isSupport = input.unitType === UnitType.SUPPORT_VEHICLE;

  if (isSupport && input.usesBarArmor) {
    const materialBar = resolveBarMaterialRating({
      barMaterialRating: input.barMaterialRating,
      barRating: input.barRating,
    });
    if (materialBar === undefined) return undefined;
    const techRating = resolveSupportVehicleArmorTechRating(
      input.armorTechRating,
      input.structuralTechRating,
    );
    if (
      getSupportVehicleBarArmorWeight(1, materialBar, techRating, true) < 0.001
    ) {
      return undefined;
    }
    return getSupportVehicleBarArmorWeight(
      totalArmorPoints,
      materialBar,
      techRating,
      isSmallSupportVehicle(input.tonnage),
    );
  }

  if (isSupport && input.barMaterialRating !== undefined) {
    return undefined;
  }

  return computeVehicleArmorWeight(
    totalArmorPoints,
    input.armorType,
    isSupport ? input.tonnage : undefined,
  );
}

/**
 * Effective armor tonnage charged in live vehicle weight composition.
 *
 * Preserves explicit paid armor tonnage (`Entity.getLabArmorTonnage`,
 * `TestEntity.java:584-586`) when it exceeds allocated points while never
 * charging less than the native tonnage required by installed allocated points
 * (`Entity.getArmorWeight`, `Entity.java:13145-13164`; `TestSupportVehicle.java:1562-1565`).
 * Non-finite/negative `armorTonnage` and Patchwork/invalid-BAR abstentions
 * preserve `state.armorTonnage` unchanged (fail-closed).
 */
export function resolveEffectiveVehicleArmorWeight(
  state: VehicleAllocatedArmorWeightInput & { readonly armorTonnage: number },
): number {
  if (!isValidWeight(state.armorTonnage)) {
    return state.armorTonnage;
  }
  const allocated = computeAllocatedVehicleArmorWeight(state);
  return allocated === undefined
    ? state.armorTonnage
    : Math.max(state.armorTonnage, allocated);
}

/**
 * Synchronize `armorTonnage` after an armor-point edit (`setLocationArmor`,
 * turret removal, or VTOL layout reset) while preserving deliberate explicit
 * paid-tonnage intent:
 * - Matched state (`paid === prevAllocated`, including stock units): tracks
 *   allocated points both up and down so live mass, editor save, and detached
 *   portable save (`BLKTankFile.java:243` / `BLKSupportTankFile.java:172`) stay
 *   identical.
 * - Explicit paid surplus (`paid > prevAllocated`): preserves the user's paid
 *   budget while points fit, raising only if points exceed the paid tonnage.
 * - Explicit paid deficit (`paid < prevAllocated`): preserves the user's lower
 *   target while trimming down, raising only if points increase past the prior
 *   allocation (live weight still charges `max(paid, allocated)`).
 * - Unresolved / Patchwork / disallowed BAR / invalid `armorTonnage`: abstains.
 */
export function syncVehicleArmorTonnageAfterPointEdit(
  prevState: VehicleAllocatedArmorWeightInput & {
    readonly armorTonnage?: number;
  },
  nextState: VehicleAllocatedArmorWeightInput,
): number | undefined {
  const paid = prevState.armorTonnage;
  if (paid === undefined || !isValidWeight(paid)) {
    return paid;
  }
  const nextAllocated = computeAllocatedVehicleArmorWeight(nextState);
  if (nextAllocated === undefined) {
    return paid;
  }
  const prevAllocated = computeAllocatedVehicleArmorWeight(prevState);
  if (prevAllocated === undefined) {
    return Math.max(paid, nextAllocated);
  }
  const paidGrams = roundWeightToGrams(paid);
  const prevGrams = roundWeightToGrams(prevAllocated);
  const nextGrams = roundWeightToGrams(nextAllocated);
  if (paidGrams === prevGrams) {
    return nextAllocated;
  }
  if (paidGrams > prevGrams) {
    return nextGrams > paidGrams ? nextAllocated : paid;
  }
  return nextGrams > prevGrams ? nextAllocated : paid;
}

// =============================================================================
// Per-Location Armor Validation
// =============================================================================

export interface ArmorLocationViolation {
  ruleId: string;
  location: string;
  allocated: number;
  maximum: number;
  message: string;
}

/** Check actual location maxima (the class total is the source rule's). */
export function validateVehicleArmorLocations(
  tonnage: number,
  allocation: Record<string, number>,
  hasTurret: boolean,
  isVTOL: boolean,
  profile?: IVehicleArmorProfile,
): ArmorLocationViolation[] {
  const context = { ...profile, hasTurret, isVTOL };
  const violations: ArmorLocationViolation[] = [];
  for (const [location, allocated] of Object.entries(allocation)) {
    const maximum = getMaxVehicleArmorForLocation({
      tonnage,
      location,
      profile: context,
    });
    if (maximum !== null && allocated > maximum) {
      violations.push({
        ruleId: 'VAL-VEHICLE-ARMOR-LOC',
        location,
        allocated,
        maximum,
        message: `${location} armor ${allocated} exceeds maximum ${maximum}`,
      });
    }
  }
  // The class total is the shared source rule's (validateVehicleSourceRules:
  // "Total armor (N) exceeds maximum (M)"), one owner for the editor and the
  // handlers (3.2-vd 4a-1).
  return violations;
}

/** Preserve inspectable invalid totals; only actual location limits clamp edits. */
export function clampLocationArmor(
  tonnage: number,
  location: string,
  points: number,
  hasTurret: boolean,
  isVTOL: boolean,
  profile?: IVehicleArmorProfile,
): number {
  const maximum = getVehicleLocationMaxArmor(
    tonnage,
    location,
    hasTurret,
    isVTOL,
    profile,
  );
  return Math.max(0, maximum === null ? points : Math.min(points, maximum));
}

/** Null is an unlimited installed armored location, as in pinned MML. */
export function getVehicleLocationMaxArmor(
  tonnage: number,
  location: string,
  hasTurret: boolean,
  isVTOL: boolean,
  profile?: IVehicleArmorProfile,
): number | null {
  return getMaxVehicleArmorForLocation({
    tonnage,
    location,
    profile: { ...profile, hasTurret, isVTOL },
  });
}

export {
  getTankMaxTotalArmor,
  getSupportVehicleMaxTotalArmor,
} from './armorLimits';
