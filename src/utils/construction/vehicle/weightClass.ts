/**
 * Vehicle Weight Class — Single TypeScript Owner (ROADMAP 3.2.9)
 *
 * Mirrors pinned MegaMek `EntityWeightClass.getWeightClass(double, Entity)` at
 * `megamek@48fcb2f64:megamek/src/megamek/common/units/EntityWeightClass.java`:
 * - `:79` `vehicleWeightLimits = { 0, 39, 59, 79, 100, 300 }`: Light <=39, Medium <=59,
 *   Heavy <=79, Assault <=100, Super Heavy above (index 5).
 * - `:76,80-97` support vehicles: under 5 t Small (`LESS_THAN_5`), Large above the
 *   per-motion Medium ceiling, else Medium (`WEIGHT_SMALL_SUPPORT` 12 to
 *   `WEIGHT_LARGE_SUPPORT` 14; display strings `messages.properties:242-244`).
 *
 * Decided by unit type and tonnage only, never by the superheavy flag: a 90 t
 * superheavy hover is Assault, and a 140 t unflagged submarine is Super Heavy.
 *
 * The support size cuts are the facts in `supportSizeClass.json`, read through
 * `getSupportVehicleSizeIndex` in `engine.ts`. Python converter mirror:
 * `scripts/megameklab-conversion/blk_vehicle_converter.py:get_weight_class`.
 * Cross-language parity test: `__tests__/weightClass.parity.test.ts`.
 */

import { WeightClass } from '@/types/enums/WeightClass';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  getSupportVehicleSizeIndex,
  hasSupportVehicleSizeTable,
} from './engine';

/** Pinned `vehicleWeightLimits` upper ceilings (`EntityWeightClass.java:79`). */
const VEHICLE_WEIGHT_CLASS_LIMITS: readonly (readonly [number, WeightClass])[] =
  [
    [39, WeightClass.LIGHT],
    [59, WeightClass.MEDIUM],
    [79, WeightClass.HEAVY],
    [100, WeightClass.ASSAULT],
  ];

const SUPPORT_WEIGHT_CLASSES = [
  WeightClass.SMALL_SUPPORT,
  WeightClass.MEDIUM_SUPPORT,
  WeightClass.LARGE_SUPPORT,
] as const;

const VEHICLE_UNIT_TYPES = new Set<string>([
  UnitType.VEHICLE,
  UnitType.VTOL,
  UnitType.SUPPORT_VEHICLE,
]);

export function isVehicleUnitType(
  unitType: UnitType | string | undefined,
): boolean {
  return unitType !== undefined && VEHICLE_UNIT_TYPES.has(unitType);
}

/** The pinned MegaMek weight class of a combat vehicle, VTOL or support vehicle. */
export function getVehicleWeightClass(
  tonnage: number,
  unitType: UnitType | string,
  motionType: GroundMotionType | string,
): WeightClass {
  if (unitType === UnitType.SUPPORT_VEHICLE) {
    // Like the Python mirror, refuse rather than guess: Java's default case
    // returns class 0, and engine.ts would fall back to a 300 t ceiling.
    if (!hasSupportVehicleSizeTable(motionType)) {
      throw new Error(
        `Support vehicle motion type ${JSON.stringify(motionType)} has no pinned size table`,
      );
    }
    return SUPPORT_WEIGHT_CLASSES[
      getSupportVehicleSizeIndex(tonnage, motionType as GroundMotionType)
    ];
  }
  for (const [limit, weightClass] of VEHICLE_WEIGHT_CLASS_LIMITS) {
    if (tonnage <= limit) return weightClass;
  }
  return WeightClass.SUPERHEAVY;
}

/**
 * The class of a saved unit record (custom library rows, API records) whose
 * motion type is untyped JSON; undefined when the record is not a vehicle, so
 * the caller keeps its own family's rule. A support record without a known
 * motion type throws, as `getVehicleWeightClass` does.
 */
export function getSavedVehicleWeightClass(
  tonnage: number,
  unitType: string | undefined,
  motionType: unknown,
): WeightClass | undefined {
  if (unitType === undefined || !isVehicleUnitType(unitType)) return undefined;
  return getVehicleWeightClass(
    tonnage,
    unitType,
    typeof motionType === 'string' ? motionType : '',
  );
}

const CATALOG_TOKEN_BY_WEIGHT_CLASS: Partial<Record<WeightClass, string>> = {
  [WeightClass.LIGHT]: 'LIGHT',
  [WeightClass.MEDIUM]: 'MEDIUM',
  [WeightClass.HEAVY]: 'HEAVY',
  [WeightClass.ASSAULT]: 'ASSAULT',
  [WeightClass.SUPERHEAVY]: 'SUPERHEAVY',
  [WeightClass.SMALL_SUPPORT]: 'SMALL_SUPPORT',
  [WeightClass.MEDIUM_SUPPORT]: 'MEDIUM_SUPPORT',
  [WeightClass.LARGE_SUPPORT]: 'LARGE_SUPPORT',
};

/** Upper-snake catalog token matching `blk_vehicle_converter.py` and PR #3471. */
export function toVehicleCatalogWeightClassToken(
  weightClass: WeightClass,
): string {
  const token = CATALOG_TOKEN_BY_WEIGHT_CLASS[weightClass];
  if (!token) {
    throw new Error(`No vehicle catalog token for weightClass: ${weightClass}`);
  }
  return token;
}
