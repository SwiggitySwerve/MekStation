/**
 * Single pure owner for aerospace and large-aerospace BV input structural guards.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`, `config/reference-policy/derivation.json`):
 * - `Aero.java:166-167,748,799-808`, `FixedWingSupport.java:136-138`,
 *   `BLKSmallCraftFile.java:125-128`, `BLKDropshipFile.java:131-135`,
 *   `BLKJumpshipFile.java:136-139`, `BLKWarshipFile.java:138-141`,
 *   `BLKSpaceStationFile.java:131-134`: constructed designs carry positive integer SI.
 * - `BVCalculator.java:235-239`: 0 BV belongs only to destroyed combat carcasses (`isCarcass()`).
 * - `TestSupportVehicle.java:1057-1061`, `ArmorType.java:92-94,1837-2057`:
 *   support vehicle BAR ratings are integers in `2..10` (`isSupportBarRating`).
 * - `BLKAeroSpaceFighterFile.java:56-59`, `BLKConvFighterFile.java:55-58`,
 *   `BLKFixedWingSupportFile.java:58-61`, `BLKSmallCraftFile.java:63-66`:
 *   tonnage is strictly positive finite (fractional allowed for FWS).
 * - `AeroBVCalculator.java:184-186`, `BVCalculator.java:1129-1132`:
 *   thrust, armor, and heat dissipation are non-negative (0 thrust valid for Life Boat,
 *   0 armor valid for Boomerang Spotter Plane, 0 heat sinks valid for FWS).
 */

import { readBlkInteger } from '@/services/conversion/blkConstructionFields';
import { isSupportBarRating } from '@/types/construction/SupportArmorCodes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { AerospaceBVDispatchInput } from './aerospaceBVUnitAdapter';

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function assertNonNegativeIntegerRecord(
  values: Readonly<Record<string, number>>,
  fieldName: string,
  prefix: string,
  allowUnknownFuselage = false,
): void {
  for (const [key, value] of Object.entries(values)) {
    // MegaMek 48fcb2f64 BLKAeroSpaceFighterFile.java:161-163,191 and
    // EquipmentType.java:84. The unarmored fuselage has T_ARMOR_UNKNOWN.
    if (
      allowUnknownFuselage &&
      value === -1 &&
      key.toUpperCase() === 'FUSELAGE'
    )
      continue;
    if (!isNonNegativeSafeInteger(value)) {
      throw new Error(
        `${prefix}: ${fieldName}.${key} must be a non-negative integer (got ${String(value)})`,
      );
    }
  }
}

/**
 * Validate required structural facts for ASF / Conventional Fighter / FWS / Small Craft
 * before building `IAerospaceBVInput`, and return the validated support BAR rating if applicable.
 */
export function assertAerospaceBVUnitInputs(
  unit: AerospaceBVDispatchInput,
  supportVehicle: boolean,
  fuselagePoints: number | undefined,
): { readonly barRating: number | undefined } {
  const label =
    typeof unit.unitType === 'string' && unit.unitType.length > 0
      ? unit.unitType
      : 'Aerospace';
  const prefix = `Invalid ${label} BV input`;

  if (
    typeof unit.tonnage !== 'number' ||
    !Number.isFinite(unit.tonnage) ||
    unit.tonnage <= 0
  ) {
    throw new Error(
      `${prefix}: tonnage must be a finite positive number (got ${String(unit.tonnage)})`,
    );
  }

  if (
    typeof unit.structuralIntegrity !== 'number' ||
    !Number.isSafeInteger(unit.structuralIntegrity) ||
    unit.structuralIntegrity < 1
  ) {
    throw new Error(
      `${prefix}: structuralIntegrity must be a positive integer (got ${String(unit.structuralIntegrity)})`,
    );
  }

  if (!unit.movement || typeof unit.movement !== 'object') {
    throw new Error(`${prefix}: missing movement`);
  }
  if (!isNonNegativeSafeInteger(unit.movement.safeThrust)) {
    throw new Error(
      `${prefix}: movement.safeThrust must be a non-negative integer (got ${String(unit.movement.safeThrust)})`,
    );
  }
  if (!isNonNegativeSafeInteger(unit.movement.maxThrust)) {
    throw new Error(
      `${prefix}: movement.maxThrust must be a non-negative integer (got ${String(unit.movement.maxThrust)})`,
    );
  }

  if (!isNonNegativeSafeInteger(unit.totalArmorPoints)) {
    throw new Error(
      `${prefix}: totalArmorPoints must be a non-negative integer (got ${String(unit.totalArmorPoints)})`,
    );
  }

  if (unit.armorByArc !== undefined) {
    assertNonNegativeIntegerRecord(unit.armorByArc, 'armorByArc', prefix);
  }

  if (unit.armorTypeByArc !== undefined) {
    assertNonNegativeIntegerRecord(
      unit.armorTypeByArc,
      'armorTypeByArc',
      prefix,
      unit.unitType === UnitType.AEROSPACE && (fuselagePoints ?? 0) === 0,
    );
    if (unit.armorByArc === undefined) {
      if (unit.armorAllocation !== undefined) {
        assertNonNegativeIntegerRecord(
          unit.armorAllocation,
          'armorAllocation',
          prefix,
        );
      } else if (unit.totalArmorPoints > 0) {
        throw new Error(
          `${prefix}: patchwork armorTypeByArc requires per-arc armor points`,
        );
      }
    }
  }

  if (unit.heatCapacity !== undefined) {
    if (
      typeof unit.heatCapacity !== 'number' ||
      !Number.isFinite(unit.heatCapacity) ||
      unit.heatCapacity < 0
    ) {
      throw new Error(
        `${prefix}: heatCapacity must be a finite non-negative number (got ${String(unit.heatCapacity)})`,
      );
    }
  } else if (unit.heatSinks !== undefined) {
    if (!isNonNegativeSafeInteger(unit.heatSinks)) {
      throw new Error(
        `${prefix}: heatSinks must be a non-negative integer (got ${String(unit.heatSinks)})`,
      );
    }
  }

  if (!supportVehicle) {
    return { barRating: undefined };
  }

  if (unit.barRating !== undefined) {
    if (!isSupportBarRating(unit.barRating)) {
      throw new Error(
        `${prefix}: Fixed-Wing Support barRating must be an integer between 2 and 10 (got ${String(unit.barRating)})`,
      );
    }
    return { barRating: unit.barRating };
  }

  if (unit.nativeAerospaceConstruction) {
    const field = readBlkInteger(
      unit.nativeAerospaceConstruction.rawTags,
      'barrating',
      unit.nativeAerospaceConstruction.barRating,
    );
    if (!field.present) {
      return { barRating: 10 };
    }
    if (!isSupportBarRating(field.value)) {
      throw new Error(
        `${prefix}: Fixed-Wing Support barrating must be an integer between 2 and 10 (got ${String(unit.nativeAerospaceConstruction.rawTags?.barrating ?? unit.nativeAerospaceConstruction.barRating)})`,
      );
    }
    return { barRating: field.value };
  }

  return { barRating: undefined };
}

/**
 * Validate defensive structural facts for DropShip and Capital Ship defensive BV.
 *
 * Rejects non-finite, negative, or non-integer SI/totalArmorPoints (and negative/non-finite
 * defensiveEquipmentBV) that would otherwise fabricate false valid positive BV, while
 * preserving normalized zero inputs (`SI === 0` / `totalArmorPoints === 0`) and
 * `calculationScope: 'defensive-only'` partial returns.
 */
export function assertLargeAerospaceDefenseInputs(
  label: 'DropShip' | 'Capital ship',
  unit: {
    readonly structuralIntegrity: number;
    readonly totalArmorPoints: number;
    readonly defensiveEquipmentBV?: number;
  },
): void {
  if (
    !Number.isFinite(unit.structuralIntegrity) ||
    !Number.isFinite(unit.totalArmorPoints)
  ) {
    throw new Error(`${label} BV requires finite SI and total armor`);
  }
  if (
    !isNonNegativeSafeInteger(unit.structuralIntegrity) ||
    !isNonNegativeSafeInteger(unit.totalArmorPoints)
  ) {
    throw new Error(
      `${label} BV requires non-negative integer SI and total armor`,
    );
  }
  if (
    unit.defensiveEquipmentBV !== undefined &&
    (typeof unit.defensiveEquipmentBV !== 'number' ||
      !Number.isFinite(unit.defensiveEquipmentBV) ||
      unit.defensiveEquipmentBV < 0)
  ) {
    throw new Error(
      `${label} BV requires finite non-negative defensiveEquipmentBV`,
    );
  }
}
