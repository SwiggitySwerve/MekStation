/**
 * Aerospace & Capital Weight Class — Single TypeScript Owner
 *
 * Mirrors pinned MegaMek `EntityWeightClass.getWeightClass(double, Entity)` at
 * `megamek@48fcb2f64:megamek/src/megamek/common/units/EntityWeightClass.java`:
 * - `:76` `LESS_THAN_5 = Math.nextAfter(5.0, Double.NEGATIVE_INFINITY)`
 * - `:92-93` `fixedWingSupportVehicleWeightLimits = { ..., LESS_THAN_5, 100, 200 }`
 * - `:100` `ASFWeightLimits = { 0, 45, 70, 100 }` (Light <=45, Medium <=70, Heavy >70; no Assault)
 * - `:101-102` `dropshipWeightLimits = { ..., 2499, 9999, 100000 }`
 * - `:103-104` `jumpshipWeightLimits = { ..., 749999, 2500000 }` (JumpShip, WarShip, SpaceStation)
 * - `:277-318` class precedence: Jumpship -> Dropship -> FixedWingSupport -> SmallCraft -> Aero
 *   (`ConvFighter extends AeroSpaceFighter extends Aero`, so ConvFighter uses `ASFWeightLimits`)
 *
 * The fixed-wing support small cut (under 5 t, `LESS_THAN_5`) is the support-vehicle rule owned by
 * `isSmallSupportVehicle` in `src/utils/construction/vehicle/engine.ts`; only the FWS medium ceiling
 * (100 t) lives here.
 *
 * Python converter mirror: `scripts/megameklab-conversion/blk_aerospace_converter.py:get_weight_class`.
 * Cross-language parity test: `src/utils/construction/aerospace/__tests__/weightClass.parity.test.ts`.
 *
 * @spec openspec/specs/aerospace-unit-system/spec.md
 */

import { WeightClass } from '@/types/enums/WeightClass';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/engine';

/** Pinned `ASFWeightLimits` upper ceilings for Light and Medium fighters (`EntityWeightClass.java:100`). */
export const ASF_LIGHT_MAX_TONNAGE = 45;
export const ASF_MEDIUM_MAX_TONNAGE = 70;

/** Pinned `fixedWingSupportVehicleWeightLimits` medium ceiling (`EntityWeightClass.java:92-93`). */
export const FWS_MEDIUM_MAX_TONNAGE = 100;

/** Pinned `dropshipWeightLimits` (`EntityWeightClass.java:101-102`). */
export const DROPSHIP_SMALL_MAX_TONNAGE = 2499;
export const DROPSHIP_MEDIUM_MAX_TONNAGE = 9999;

/** Pinned `jumpshipWeightLimits` (`EntityWeightClass.java:103-104`). */
export const CAPITAL_SMALL_MAX_TONNAGE = 749999;

export interface AerospaceWeightClassOptions {
  readonly unitType?: UnitType | string;
  readonly subType?: AerospaceSubType | string;
  readonly isFixedWingSupport?: boolean;
}

const CAPITAL_SHIP_TYPES = new Set<string>([
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
  'Jumpship',
  'Warship',
  'SpaceStation',
]);

const DROPSHIP_TYPES = new Set<string>([UnitType.DROPSHIP, 'Dropship']);

const SMALL_CRAFT_TYPES = new Set<string>([
  UnitType.SMALL_CRAFT,
  AerospaceSubType.SMALL_CRAFT,
  'SmallCraft',
]);

const AEROSPACE_OR_CAPITAL_UNIT_TYPES = new Set<string>([
  UnitType.AEROSPACE,
  UnitType.CONVENTIONAL_FIGHTER,
  UnitType.SMALL_CRAFT,
  UnitType.DROPSHIP,
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
  'Aero',
  'AeroSpaceFighter',
  'ConvFighter',
  'FixedWingSupport',
  'SmallCraft',
  'Dropship',
  'Jumpship',
  'Warship',
  'SpaceStation',
]);

export function isAerospaceOrCapitalUnitType(
  unitType: UnitType | string | undefined,
): boolean {
  return (
    unitType !== undefined && AEROSPACE_OR_CAPITAL_UNIT_TYPES.has(unitType)
  );
}

/**
 * Derive the pinned MegaMek weight class for any aerospace or capital unit.
 *
 * Precedence matches `EntityWeightClass.getWeightClass(double, Entity)` (`:288-318`):
 * 1. JumpShip / WarShip / Space Station (`<=749,999` Small, else Large)
 * 2. DropShip (`<=2,499` Small, `<=9,999` Medium, else Large)
 * 3. Fixed-Wing Support (`<5` Small Support, `<=100` Medium Support, else Large Support)
 * 4. Small Craft (always Small Craft)
 * 5. Aerospace Fighter / Conventional Fighter (`<=45` Light, `<=70` Medium, else Heavy)
 */
export function getAerospaceWeightClass(
  tonnage: number,
  options: AerospaceWeightClassOptions = {},
): WeightClass {
  const { unitType, subType, isFixedWingSupport } = options;

  if (
    (unitType !== undefined && CAPITAL_SHIP_TYPES.has(unitType)) ||
    (subType !== undefined && CAPITAL_SHIP_TYPES.has(subType))
  ) {
    return tonnage <= CAPITAL_SMALL_MAX_TONNAGE
      ? WeightClass.SMALL_CAPITAL
      : WeightClass.LARGE_CAPITAL;
  }

  if (
    (unitType !== undefined && DROPSHIP_TYPES.has(unitType)) ||
    (subType !== undefined && DROPSHIP_TYPES.has(subType))
  ) {
    if (tonnage <= DROPSHIP_SMALL_MAX_TONNAGE)
      return WeightClass.SMALL_DROPSHIP;
    if (tonnage <= DROPSHIP_MEDIUM_MAX_TONNAGE)
      return WeightClass.MEDIUM_DROPSHIP;
    return WeightClass.LARGE_DROPSHIP;
  }

  if (
    isFixedWingSupport === true ||
    subType === 'FixedWingSupport' ||
    unitType === 'FixedWingSupport'
  ) {
    if (isSmallSupportVehicle(tonnage)) {
      return WeightClass.SMALL_SUPPORT;
    }
    return tonnage <= FWS_MEDIUM_MAX_TONNAGE
      ? WeightClass.MEDIUM_SUPPORT
      : WeightClass.LARGE_SUPPORT;
  }

  if (
    (unitType !== undefined && SMALL_CRAFT_TYPES.has(unitType)) ||
    (subType !== undefined && SMALL_CRAFT_TYPES.has(subType))
  ) {
    return WeightClass.SMALL_CRAFT;
  }

  if (tonnage <= ASF_LIGHT_MAX_TONNAGE) return WeightClass.LIGHT;
  if (tonnage <= ASF_MEDIUM_MAX_TONNAGE) return WeightClass.MEDIUM;
  return WeightClass.HEAVY;
}

const CATALOG_TOKEN_BY_WEIGHT_CLASS: Partial<Record<WeightClass, string>> = {
  [WeightClass.LIGHT]: 'LIGHT',
  [WeightClass.MEDIUM]: 'MEDIUM',
  [WeightClass.HEAVY]: 'HEAVY',
  [WeightClass.SMALL_CRAFT]: 'SMALL_CRAFT',
  [WeightClass.SMALL_SUPPORT]: 'SMALL_SUPPORT',
  [WeightClass.MEDIUM_SUPPORT]: 'MEDIUM_SUPPORT',
  [WeightClass.LARGE_SUPPORT]: 'LARGE_SUPPORT',
  [WeightClass.SMALL_DROPSHIP]: 'SMALL_DROPSHIP',
  [WeightClass.MEDIUM_DROPSHIP]: 'MEDIUM_DROPSHIP',
  [WeightClass.LARGE_DROPSHIP]: 'LARGE_DROPSHIP',
  [WeightClass.SMALL_CAPITAL]: 'SMALL_CAPITAL',
  [WeightClass.LARGE_CAPITAL]: 'LARGE_CAPITAL',
};

/** Upper-snake catalog token matching `blk_aerospace_converter.py` and PR #3471. */
export function toAerospaceCatalogWeightClassToken(
  weightClass: WeightClass,
): string {
  const token = CATALOG_TOKEN_BY_WEIGHT_CLASS[weightClass];
  if (!token) {
    throw new Error(
      `No aerospace catalog token for weightClass: ${weightClass}`,
    );
  }
  return token;
}
