/**
 * Shared unit overweight tolerance rule sourced from pinned MegaMek & mm-data.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - mm-data: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 *
 * Java citations (`megamek/src/megamek/common/...` at `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `verifier/TestXMLOption.java:54-55,148-150`: `maxOverweight` defaults to `0.25` t.
 * - `verifier/EntityVerifier.java:79-95`: six JAXB fields (`mekOption`, `protomekOption`,
 *   `tankOption`, `aeroOption`, `baOption`, `infOption`) default via `new TestXMLOption()`.
 * - `megamek/testresources/data/mekfiles/UnitVerifierOptions.xml:34-36,84-86,135-137`
 *   (byte-identical to `mm-data/data/mekfiles/UnitVerifierOptions.xml`, blob
 *   `1c4633f146b5afc1ef516c7159bdb3199ae96918`): defines `<maxOverweight>0</maxOverweight>`
 *   for `<mek>`, `<protomek>`, and `<tank>` only. `<aero>` is omitted, so JAXB retains
 *   `aeroOption.maxOverweight = 0.25` (asserted in `EntityVerifierTest.java:72`).
 * - `verifier/TestEntity.java:137-163` (`getEntityVerifier`):
 *   - `:143-144` `ETYPE_MEK` -> `TestMek(mekOption -> 0)`
 *   - `:145-146` `ETYPE_PROTOMEK` -> `TestProtoMek(protomekOption -> 0)`
 *   - `:147-148` `unit.isSupportVehicle()` -> `TestSupportVehicle(tankOption -> 0)`
 *     (evaluated BEFORE `ETYPE_SMALL_CRAFT`, `ETYPE_JUMPSHIP`, and `ETYPE_AERO`)
 *   - `:149-150` `ETYPE_TANK` -> `TestTank(tankOption -> 0)`
 *   - `:151-152` `ETYPE_SMALL_CRAFT` (`SmallCraft`, `Dropship`) -> `TestSmallCraft(aeroOption -> 0.25)`
 *   - `:153-154` `ETYPE_JUMPSHIP` (`Jumpship`, `Warship`, `SpaceStation`) -> `TestAdvancedAerospace(aeroOption -> 0.25)`
 *   - `:155-156` `ETYPE_AERO` (`AeroSpaceFighter`, non-FWS `ConvFighter`) -> `TestAero(aeroOption -> 0.25)`
 * - `units/FixedWingSupport.java:57,131-133`: `FixedWingSupport extends ConvFighter` and
 *   overrides `isSupportVehicle()` to return `true`, so it routes to `TestSupportVehicle`
 *   with `tankOption` (`0` t), NOT `TestAero` (`0.25` t).
 * - `verifier/TestEntity.java:246-248,1063-1094` (`correctWeight`): rejects iff
 *   `(weight + getMaxOverweight()) < weightSum`, called by `TestAero.java:793`,
 *   `TestSmallCraft.java:560`, `TestAdvancedAerospace.java:661`, `TestSupportVehicle.java:1006`.
 */

import type { IUnitOverweightContext } from '@/utils/physical/unitMassStandard';

import { resolveAerospaceChassisFamily } from '@/utils/construction/aerospace/sourceFamily';
import {
  formatTonnage,
  type MassPrecision,
  roundTonnage,
  tonnageDifference,
} from '@/utils/physical/tonnage';
import { formatKilograms } from '@/utils/physical/unitMassFormatting';
import {
  isBattleArmorType,
  isSupportMassContext,
  usesKilogramStandard,
} from '@/utils/physical/unitMassStandard';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { isPositiveTonnage } from './unitTonnage';

/** TestXMLOption.java:54-55, EntityVerifier.java:88-93. Both aero and
 * battle armor retain the default. TestBattleArmor.java:1038,1050-1052
 * applies it only to the whole squad. */
const DEFAULT_MAX_OVERWEIGHT_TONS = 0.25;
export const AERO_MAX_OVERWEIGHT_TONS = DEFAULT_MAX_OVERWEIGHT_TONS;

/** Strict `0` t tolerance for `<mek>`, `<protomek>`, `<tank>` (including support vehicles & FWS) and fallback. */
export const STRICT_MAX_OVERWEIGHT_TONS = 0;

export {
  type IUnitOverweightContext,
  unitOverweightContextFromRecord,
  usesKilogramStandard,
} from '@/utils/physical/unitMassStandard';

/**
 * Return the pinned MegaMek `getMaxOverweight()` tolerance in tons for a unit context.
 *
 * Fails closed to `0` t for omitted, unknown, support-vehicle (including Fixed-Wing Support),
 * or conflicting unit descriptors.
 */
export function getMaxOverweight(context?: IUnitOverweightContext): number {
  if (!context) return STRICT_MAX_OVERWEIGHT_TONS;
  if (isSupportMassContext(context)) return STRICT_MAX_OVERWEIGHT_TONS;

  const candidates = [
    context.sourceUnitType,
    context.unitType,
    context.subType,
  ];
  let family: ReturnType<typeof resolveAerospaceChassisFamily> | 'battleArmor';
  for (const name of candidates) {
    if (name === undefined) continue;
    if (typeof name !== 'string') return STRICT_MAX_OVERWEIGHT_TONS;
    const candidate = isBattleArmorType(name)
      ? 'battleArmor'
      : resolveAerospaceChassisFamily(name);
    if (!candidate || (family && candidate !== family))
      return STRICT_MAX_OVERWEIGHT_TONS;
    family = candidate;
  }
  return family ? DEFAULT_MAX_OVERWEIGHT_TONS : STRICT_MAX_OVERWEIGHT_TONS;
}

export interface IUnitWeightAssessment {
  readonly allocated: number;
  readonly design: number;
  readonly limit: number;
  /** Signed design capacity, excluding any allowed excess. */
  readonly remaining: number;
  /** Signed amount above the family-specific limit. */
  readonly excess: number;
  readonly overweight: boolean;
}

function assessWeightCore(
  totalWeight: number,
  capacity: number,
  allowance: number,
  requirePositiveCapacity: boolean,
  precision: MassPrecision,
): IUnitWeightAssessment {
  const allocated = isValidWeight(totalWeight)
    ? roundTonnage(totalWeight, precision)
    : NaN;
  const capacityValid = requirePositiveCapacity
    ? isPositiveTonnage(capacity)
    : isValidWeight(capacity);
  const design = capacityValid ? roundTonnage(capacity, precision) : NaN;
  const limit =
    Number.isFinite(design) && isValidWeight(allowance)
      ? roundTonnage(design + allowance, precision)
      : NaN;
  const remaining = tonnageDifference(design, allocated, precision);
  const excess = tonnageDifference(allocated, limit, precision);
  return {
    allocated,
    design,
    limit,
    remaining,
    excess,
    overweight: !Number.isFinite(excess) || excess > 0,
  };
}

/**
 * The allowances are the pinned TestEntity.java:1083 rule. MekStation
 * compares the finished design and its limit in whole kg for kg-standard
 * construction and whole hundredths of a ton otherwise.
 * Whole-unit assessments fail closed on nonpositive, nonfinite, or malformed
 * design tonnage and negative/nonfinite used mass before rounding.
 */
export function assessUnitWeight(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): IUnitWeightAssessment {
  return assessWeightWithAllowance(
    totalWeight,
    tonnage,
    getMaxOverweight(context),
    context,
  );
}

/** Compare a completed whole-unit allocation with a positive design tonnage
 * and its measured allowance. The numeric audit holds the allowance constant
 * to isolate rounding effects. */
export function assessWeightWithAllowance(
  totalWeight: number,
  tonnage: number,
  allowance: number,
  context?: IUnitOverweightContext,
): IUnitWeightAssessment {
  const precision = usesKilogramStandard(tonnage, context)
    ? 'kilogram'
    : 'ton-hundredths';
  return assessWeightCore(totalWeight, tonnage, allowance, true, precision);
}

export function isUnitOverweight(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): boolean {
  return assessUnitWeight(totalWeight, tonnage, context).overweight;
}

/**
 * Compare a component load against a non-negative component capacity cap
 * (`>= 0`, strict `0` t allowance) at the component's specified precision.
 *
 * Use for sub-component caps that legitimately reach `0` t (e.g. Quad ProtoMech
 * arm caps, 5-9 t fighter wing heavy-weapon caps, 0 t OmniVehicle turret
 * allowances). Whole-unit chassis checks use `assessUnitWeight` instead.
 */
export function assessWeightCap(
  usedWeight: number,
  capacity: number,
  precision: MassPrecision = 'ton-hundredths',
): IUnitWeightAssessment {
  return assessWeightCore(
    usedWeight,
    capacity,
    STRICT_MAX_OVERWEIGHT_TONS,
    false,
    precision,
  );
}

/** True when a component load exceeds its non-negative cap or either input is invalid. */
export function isOverWeightCap(
  usedWeight: number,
  capacity: number,
  precision: MassPrecision = 'ton-hundredths',
): boolean {
  return assessWeightCap(usedWeight, capacity, precision).overweight;
}

/** Total-mass rule used by AbstractUnitTypeHandler.validate and shared consumers. */
export function unitOverweightErrors(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): string[] {
  const { allocated, design, limit, excess, overweight } = assessUnitWeight(
    totalWeight,
    tonnage,
    context,
  );
  if (
    !Number.isFinite(allocated) ||
    !Number.isFinite(design) ||
    !Number.isFinite(limit) ||
    !Number.isFinite(excess)
  ) {
    return [
      `Invalid weight comparison: total weight (${totalWeight}) must be a finite nonnegative number and tonnage (${tonnage}) must be a positive finite number`,
    ];
  }
  if (!overweight) return [];
  const kg = usesKilogramStandard(tonnage, context);
  const used = kg
    ? formatKilograms(allocated)
    : `${formatTonnage(allocated, 2)}t`;
  const budget = kg ? formatKilograms(design) : `${formatTonnage(design)}t`;
  return [`Total weight (${used}) exceeds tonnage (${budget})`];
}

export type WeightInputIssueReason =
  | 'unavailable'
  | 'negative'
  | 'non-positive';

export interface IWeightInputIssue {
  readonly reason: WeightInputIssueReason;
  readonly actual: string;
}

export type UnitWeightEvaluation =
  | { readonly kind: 'skipped' }
  | {
      readonly kind: 'invalid';
      readonly capacityIssue?: IWeightInputIssue;
      readonly usedIssue?: IWeightInputIssue;
      readonly assessment: IUnitWeightAssessment;
    }
  | {
      readonly kind: 'overweight';
      readonly assessment: IUnitWeightAssessment;
    }
  | {
      readonly kind: 'valid';
      readonly assessment: IUnitWeightAssessment;
    };

/** Validate a present installed/used weight input while preserving raw negative values. */
export function inspectUsedWeightInput(
  rawUsed: unknown,
): IWeightInputIssue | undefined {
  if (typeof rawUsed !== 'number' || !Number.isFinite(rawUsed)) {
    return { reason: 'unavailable', actual: 'unavailable' };
  }
  if (!isValidWeight(rawUsed)) {
    return { reason: 'negative', actual: String(rawUsed) };
  }
  if (!Number.isFinite(roundTonnage(rawUsed))) {
    return { reason: 'unavailable', actual: 'unavailable' };
  }
  return undefined;
}

/** Validate a present chassis capacity/tonnage input while preserving raw non-positive values. */
export function inspectCapacityInput(
  rawCapacity: unknown,
): IWeightInputIssue | undefined {
  if (typeof rawCapacity !== 'number' || !Number.isFinite(rawCapacity)) {
    return { reason: 'unavailable', actual: 'unavailable' };
  }
  if (!isPositiveTonnage(rawCapacity)) {
    return { reason: 'non-positive', actual: String(rawCapacity) };
  }
  if (!Number.isFinite(roundTonnage(rawCapacity))) {
    return { reason: 'unavailable', actual: 'unavailable' };
  }
  return undefined;
}

/** Whether a record has weight fields that general weight validators should check. */
export function hasCheckableUnitWeight(
  rawUsed: unknown,
  rawCapacity: unknown,
): boolean {
  return (
    (rawUsed !== undefined && rawCapacity !== undefined) ||
    (rawUsed !== undefined && inspectUsedWeightInput(rawUsed) !== undefined) ||
    (rawCapacity !== undefined &&
      inspectCapacityInput(rawCapacity) !== undefined)
  );
}

/** Shared owner for TotalWeightRule, WeightOverflowValidation, and checkWeightConsistency. */
export function evaluateUnitWeightInputs(
  rawUsed: unknown,
  rawCapacity: unknown,
  context?: IUnitOverweightContext,
): UnitWeightEvaluation {
  const capacityIssue =
    rawCapacity !== undefined ? inspectCapacityInput(rawCapacity) : undefined;
  const usedIssue =
    rawUsed !== undefined ? inspectUsedWeightInput(rawUsed) : undefined;

  if (
    !capacityIssue &&
    !usedIssue &&
    (rawCapacity === undefined || rawUsed === undefined)
  ) {
    return { kind: 'skipped' };
  }

  const capacity = typeof rawCapacity === 'number' ? rawCapacity : Number.NaN;
  const used = typeof rawUsed === 'number' ? rawUsed : Number.NaN;
  const assessment = assessUnitWeight(used, capacity, context);

  if (
    capacityIssue ||
    usedIssue ||
    !Number.isFinite(assessment.allocated) ||
    !Number.isFinite(assessment.design) ||
    !Number.isFinite(assessment.excess)
  ) {
    const fallbackUsedIssue =
      !capacityIssue && !usedIssue
        ? { reason: 'unavailable' as const, actual: 'unavailable' }
        : usedIssue;
    return {
      kind: 'invalid',
      capacityIssue,
      usedIssue: fallbackUsedIssue,
      assessment,
    };
  }

  if (assessment.overweight) {
    return { kind: 'overweight', assessment };
  }

  return { kind: 'valid', assessment };
}
