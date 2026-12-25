/**
 * Vehicle Turret System Calculations
 *
 * Implements turret weight rules and eligibility checks per TechManual:
 *
 * - Single turret: 10% of turret-mounted equipment weight, ceil to half-ton
 * - Dual turret: each turret weighs 10% of its own equipment (no tonnage floor)
 * - Chin turret (VTOL only): same 10% rule as an ordinary combat turret
 * - Sponson turret: 5% of equipment weight per sponson (pair = 10%)
 * - None: no turret weight
 */

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  TurretType,
  type ITurretConfiguration,
} from '@/types/unit/VehicleInterfaces';
import { HEAT_SINK_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { formatTonnage, tonnageDifference } from '@/utils/physical/tonnage';
import { ceilComponentTons, isValidWeight } from '@/utils/physical/weightUtils';
import { isOverWeightCap } from '@/utils/validation/unitWeight';

import { isNativeMegaMekArmorTypeId } from '../catalogWeight';
import { roundSupportComponentWeight } from './supportRounding';

/**
 * Project explicit installed locations without inventing a missing turret.
 * Legacy type/toggle disagreements still need separate construction validation.
 */
export function getInstalledVehicleTurretType(
  primary: ITurretConfiguration | null,
  secondary: ITurretConfiguration | null,
): TurretType {
  const type = primary?.type ?? TurretType.NONE;
  if (type === TurretType.NONE) return TurretType.NONE;
  if (secondary && secondary.type !== TurretType.NONE) return TurretType.DUAL;
  return type === TurretType.DUAL ? TurretType.SINGLE : type;
}

// =============================================================================
// Turret Weight Computation
// =============================================================================

/**
 * Compute turret structure weight from the weight of equipment mounted in it.
 *
 * Uses `RoundWeight.STANDARD` gram truncation (`RoundWeight.java:56-68,119-121`,
 * `MiscType.java:563-591` at MegaMek `48fcb2f64`) via `ceilComponentTons` so
 * sub-gram IEEE-754 sum noise never adds a phantom +0.5 t while preserving
 * genuine positive overshoots.
 *
 * @param turretType - Type of turret
 * @param equipmentWeightInTurret - Resolved qualifying equipment tons, excluding ammo
 * @returns Turret structure weight in tons, or NaN when equipment weight is invalid
 */
export function computeTurretWeight(
  turretType: TurretType,
  equipmentWeightInTurret: number,
  kilograms = false,
): number {
  if (turretType === TurretType.NONE) return 0;
  if (!isValidWeight(equipmentWeightInTurret)) return Number.NaN;
  if (equipmentWeightInTurret === 0) return 0;
  const increment = kilograms ? 'kilogram' : 'half-ton';

  switch (turretType) {
    case TurretType.SINGLE:
    case TurretType.DUAL:
    case TurretType.CHIN:
      // Each turret: 10% of its own equipment, rounded independently.
      // This function handles one turret at a time; the caller sums both.
      return ceilComponentTons(equipmentWeightInTurret * 0.1, increment);

    case TurretType.SPONSON_LEFT:
    case TurretType.SPONSON_RIGHT:
      // Each sponson: 5% of its own equipment weight
      return ceilComponentTons(equipmentWeightInTurret * 0.05, increment);

    default:
      return 0;
  }
}

/**
 * Whether a support vehicle turret's mechanism rounds to the kilogram. Under 5 t
 * the first turret does (TestTank.java:198-204) and the second does not: it
 * rounds up to the half ton like any tank's (getTankWeightDualTurret,
 * TestTank.java:210-226, used by TestSupportVehicle.java:845-847, MegaMek
 * 48fcb2f64). MegaMek's base-chassis limit check (TestTank.java:856-865) uses
 * kilograms for both; this follows the mass it computes.
 */
export function turretRoundsToKilogram(
  location: string,
  smallSupport: boolean,
): boolean {
  return smallSupport && location !== VehicleLocation.TURRET_2;
}

export interface VehicleTurretMechanismResult {
  weight: number | null;
  allowanceOverloaded: boolean | null;
  issues: readonly string[];
}

/** MiscType.java:563-591 at 48fcb2f6. Native equipment records share the
 * rounded aggregate mechanism, rather than rounding each half independently.
 * Legacy configured left/right turrets above retain their per-side contract.
 */
export function computeVehicleSponsonMechanismWeight(context: {
  equipmentWeight: number | null;
  count: number;
  isOmni?: boolean;
  baseChassisWeight?: number;
  kilograms?: boolean;
}): number | null {
  const { equipmentWeight, count, isOmni, baseChassisWeight } = context;
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  if (isOmni && baseChassisWeight !== undefined) {
    if (!Number.isFinite(baseChassisWeight)) return null;
    if (baseChassisWeight >= 0) return baseChassisWeight / count;
  }
  if (equipmentWeight === null || !isValidWeight(equipmentWeight)) return null;
  const rounded =
    computeTurretWeight(TurretType.SINGLE, equipmentWeight, context.kilograms) /
    count;
  return Number.isFinite(rounded) ? rounded : null;
}

/** MiscType.java:592-603 at 48fcb2f64. A fixed chassis weight (even zero, and
 * even off an Omni chassis) is split over the pintles; otherwise a pintle
 * weighs 5% of the pintle-mounted weapons in its own location, rounded up
 * (kilograms on a small support vehicle, half ton otherwise). A negative fixed
 * weight is MegaMek's unassigned sentinel.
 */
export function computeVehiclePintleMechanismWeight(context: {
  weaponWeight: number | null;
  count: number;
  baseChassisWeight?: number;
  kilograms?: boolean;
}): number | null {
  const { weaponWeight, count, baseChassisWeight } = context;
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  if (baseChassisWeight !== undefined) {
    if (!Number.isFinite(baseChassisWeight)) return null;
    if (baseChassisWeight >= 0) return baseChassisWeight / count;
  }
  if (weaponWeight === null || !isValidWeight(weaponWeight)) return null;
  const rounded = roundSupportComponentWeight(
    weaponWeight / 20,
    0,
    context.kilograms ?? false,
  );
  return Number.isFinite(rounded) ? rounded : null;
}

/** One mount as the sponson and pintle mechanisms see it. */
export interface IVehicleMechanismMount<Location> {
  id: string;
  location: Location;
  /** Null while unresolved; mechanism mounts are overwritten by the pass. */
  weight: number | null;
  weapon: boolean;
  pintleMounted: boolean;
  /** Non-ammunition, non-heat-sink, non-armor equipment mounted on a sponson. */
  sponsonPayload: boolean;
}

/** The sponson basis (MiscType.java:576-584): everything sponson-mounted except
 * ammunition, heat sinks and armor.
 */
export function isSponsonMechanismPayload(mount: {
  isSponsonMounted: boolean;
  isAmmunition: boolean;
  id: string;
}): boolean {
  return (
    mount.isSponsonMounted &&
    !mount.isAmmunition &&
    !HEAT_SINK_EQUIPMENT_IDS.includes(mount.id) &&
    !isNativeMegaMekArmorTypeId(mount.id)
  );
}

/** The catalog identities of the two mechanism mounts the pass below weighs. */
const SPONSON_MOUNT_ID = 'vehicular-sponson-turret';
const PINTLE_MOUNT_ID = 'pintle-mount';
export const isVehicleMechanismMountId = (id: string): boolean =>
  id === SPONSON_MOUNT_ID || id === PINTLE_MOUNT_ID;

const sumKnown = (weights: readonly (number | null)[]): number | null =>
  weights.some((weight) => weight === null)
    ? null
    : weights.reduce<number>((total, weight) => total + (weight ?? 0), 0);

/**
 * Weigh every sponson and pintle mechanism mount in place, for the editor and
 * the support handler alike. A mechanism whose basis has an unresolved mass is
 * left null (unavailable), never charged as if that mass were zero.
 */
export function applyVehicleMountMechanismWeights<Location>(
  mounts: IVehicleMechanismMount<Location>[],
  context: {
    isOmni?: boolean;
    baseChassisWeight?: number;
    kilograms?: boolean;
  },
): { sponsonUnavailable: boolean; pintleUnavailable: boolean } {
  const sponsons = mounts.filter((m) => m.id === SPONSON_MOUNT_ID);
  const pintles = mounts.filter((m) => m.id === PINTLE_MOUNT_ID);
  const { isOmni, baseChassisWeight, kilograms } = context;
  let sponsonUnavailable = false;
  let pintleUnavailable = false;
  if (sponsons.length) {
    const weight = computeVehicleSponsonMechanismWeight({
      equipmentWeight: sumKnown(
        mounts.filter((m) => m.sponsonPayload).map((m) => m.weight),
      ),
      count: sponsons.length,
      isOmni,
      baseChassisWeight,
      kilograms,
    });
    for (const mount of sponsons) mount.weight = weight;
    sponsonUnavailable = weight === null;
  }
  for (const pintle of pintles) {
    const weight = computeVehiclePintleMechanismWeight({
      weaponWeight: sumKnown(
        mounts
          .filter(
            (m) =>
              m.weapon && m.pintleMounted && m.location === pintle.location,
          )
          .map((m) => m.weight),
      ),
      count: pintles.length,
      baseChassisWeight,
      kilograms,
    });
    pintle.weight = weight;
    if (weight === null) pintleUnavailable = true;
  }
  return { sponsonUnavailable, pintleUnavailable };
}

export interface VehicleTurretMechanismContext {
  type: TurretType;
  equipmentWeight: number | null;
  isOmni?: boolean;
  baseChassisWeight?: number;
  isSupportVehicle?: boolean;
}

/**
 * Keep assigned Omni mechanism mass separate from required mechanism mass.
 * Legacy capacity/usage fields have no authority.
 */
export function computeVehicleTurretMechanismWeight(
  context: VehicleTurretMechanismContext,
): VehicleTurretMechanismResult {
  const { type, equipmentWeight, isOmni, baseChassisWeight } = context;
  if (
    isOmni &&
    baseChassisWeight !== undefined &&
    !Number.isFinite(baseChassisWeight)
  ) {
    return {
      weight: null,
      allowanceOverloaded: null,
      issues: ['Omni mechanism allowance is nonfinite'],
    };
  }
  const assigned =
    isOmni && baseChassisWeight !== undefined && baseChassisWeight >= 0;
  if (type === TurretType.NONE && !assigned)
    return { weight: 0, allowanceOverloaded: false, issues: [] };
  if (
    isOmni &&
    (context.isSupportVehicle ||
      type === TurretType.SPONSON_LEFT ||
      type === TurretType.SPONSON_RIGHT)
  ) {
    return {
      weight: null,
      allowanceOverloaded: null,
      issues: ['Omni support/sponson mechanism calculation is unsupported'],
    };
  }
  if (
    type !== TurretType.NONE &&
    equipmentWeight !== null &&
    !isValidWeight(equipmentWeight)
  ) {
    return {
      weight: null,
      allowanceOverloaded: null,
      issues: ['Mechanism equipment mass is invalid'],
    };
  }
  const required =
    type === TurretType.NONE
      ? 0
      : equipmentWeight === null
        ? null
        : computeTurretWeight(type, equipmentWeight);
  const weight = assigned
    ? baseChassisWeight === 0
      ? 0
      : ceilComponentTons(baseChassisWeight, 'half-ton')
    : required;
  if (weight !== null && !Number.isFinite(weight)) {
    return {
      weight: null,
      allowanceOverloaded: null,
      issues: ['Rounded mechanism mass is nonfinite'],
    };
  }
  return {
    weight,
    // Tank.java:3135-3169 & TestTank.java:182-234,842-879 (48fcb2f64a1b) define
    // the Omni allowance limit; MekStation local policy compares in hundredths.
    allowanceOverloaded:
      required === null
        ? null
        : assigned
          ? isOverWeightCap(required, baseChassisWeight)
          : false,
    issues: [],
  };
}

// =============================================================================
// Turret Eligibility
// =============================================================================

/** S10/S12: explicit per-turret allowance, never a total pod budget.
 * Tank.java:3135-3169; TestTank.java:182-234,842-879 (48fcb2f6).
 */
export function getVehicleTurretMechanismFigures(
  context: VehicleTurretMechanismContext,
): VehicleTurretMechanismResult & {
  allowance: number | null;
  required: number | null;
  remaining: number | null;
} {
  const assigned = computeVehicleTurretMechanismWeight(context);
  const required = computeVehicleTurretMechanismWeight({
    ...context,
    baseChassisWeight: undefined,
  }).weight;
  const allowance =
    context.isOmni &&
    context.baseChassisWeight !== undefined &&
    Number.isFinite(context.baseChassisWeight) &&
    context.baseChassisWeight >= 0
      ? context.baseChassisWeight
      : null;
  const rawRemaining =
    allowance !== null && required !== null && assigned.issues.length === 0
      ? tonnageDifference(allowance, required)
      : null;
  return {
    ...assigned,
    allowance,
    required,
    remaining:
      rawRemaining !== null && Number.isFinite(rawRemaining)
        ? rawRemaining
        : null,
  };
}

export interface TurretEligibilityResult {
  isEligible: boolean;
  errors: Array<{ ruleId: string; message: string }>;
}

/**
 * Validate that a turret configuration is legal for the given motion type.
 *
 * Emits VAL-VEHICLE-TURRET errors for:
 * - Non-chin turret (single or dual) on VTOLs
 * - Chin turret on non-VTOL vehicles
 */
export function validateTurretEligibility(
  turretType: TurretType,
  motionType: GroundMotionType,
): TurretEligibilityResult {
  const errors: Array<{ ruleId: string; message: string }> = [];
  const isVTOL = motionType === GroundMotionType.VTOL;

  switch (turretType) {
    case TurretType.NONE:
      // Always valid
      break;

    case TurretType.CHIN:
      if (!isVTOL) {
        errors.push({
          ruleId: 'VAL-VEHICLE-TURRET',
          message: 'Chin turret is only available on VTOL vehicles',
        });
      }
      break;

    case TurretType.SINGLE:
    case TurretType.SPONSON_LEFT:
    case TurretType.SPONSON_RIGHT:
      if (isVTOL) {
        errors.push({
          ruleId: 'VAL-VEHICLE-TURRET',
          message: `VTOLs may only use None or Chin turret configuration — ${turretType} is not permitted`,
        });
      }
      break;

    case TurretType.DUAL:
      if (isVTOL) {
        errors.push({
          ruleId: 'VAL-VEHICLE-TURRET',
          message:
            'VTOLs may only use None or Chin turret configuration — Dual is not permitted',
        });
      }
      // No dual-turret tonnage floor at MegaMek 48fcb2f64: BLKTankFile.java:174-193
      // installs dual turrets from the armor layout, TestTank.java:209-227 weighs
      // the secondary, and isValidTankLocation:974-1042 accepts both turrets.
      break;
  }

  return {
    isEligible: errors.length === 0,
    errors,
  };
}

/** The error when the mechanism or the declared turret mass cannot be compared. */
export function unusableTurretMassErrors(
  turretType: TurretType,
  currentTurretWeight: number | null,
  issues: readonly string[],
): Array<{ ruleId: string; message: string }> {
  const usable =
    !issues.length &&
    (turretType === TurretType.NONE ||
      currentTurretWeight === null ||
      isValidWeight(currentTurretWeight));
  return usable
    ? []
    : [
        {
          ruleId: 'VAL-VEHICLE-TURRET',
          message: `Turret mass is incomplete or invalid${issues.length ? `: ${issues.join('; ')}` : ''}`,
        },
      ];
}

/**
 * Validate the 10% turret weight rule for a turret configuration.
 *
 * @param turretType - Type of turret
 * @param equipmentWeight - Turret equipment weight in tons, excluding ammunition
 * @param currentTurretWeight - Declared turret weight (must equal computed)
 */
export function validateTurretWeight(
  turretType: TurretType,
  equipmentWeight: number | null,
  currentTurretWeight: number | null,
  context: Omit<VehicleTurretMechanismContext, 'type' | 'equipmentWeight'> = {},
): Array<{ ruleId: string; message: string }> {
  const errors: Array<{ ruleId: string; message: string }> = [];

  const result = computeVehicleTurretMechanismWeight({
    ...context,
    type: turretType,
    equipmentWeight,
  });
  const expected = result.weight;
  const unusable = unusableTurretMassErrors(
    turretType,
    currentTurretWeight,
    result.issues,
  );
  if (unusable.length) return unusable;
  if (turretType === TurretType.NONE) return errors;
  // MekStation local policy override: compare mechanism tonnage in integer
  // hundredths rather than an ad-hoc 0.001 t epsilon (packages/engine/src/utils/physical/tonnage.ts).
  if (
    expected !== null &&
    currentTurretWeight !== null &&
    tonnageDifference(currentTurretWeight, expected) !== 0
  ) {
    errors.push({
      ruleId: 'VAL-VEHICLE-TURRET',
      message: `Turret mechanism weight should be ${formatTonnage(expected)}t — found ${formatTonnage(currentTurretWeight)}t`,
    });
  }
  if (result.allowanceOverloaded)
    errors.push({
      ruleId: 'VAL-VEHICLE-TURRET',
      message: `Turret mechanism requirement exceeds the assigned Omni base-chassis allowance ${formatTonnage(context.baseChassisWeight ?? Number.NaN)}t`,
    });
  return errors;
}
