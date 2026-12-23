/**
 * Single shared owner for Support Vehicle non-BAR uniform armor budget math:
 * per-point weight rounded to the nearest kilogram, raw/available armor points
 * bought by a tonnage, and maximum useful armor tonnage for the class cap.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:630-639` (`armorWeightPerPoint`: `round(1.0 / ppt, Ceil.KILO)`)
 *   - `TestEntity.java:339-341,355-357,1127-1168` (`ceil`, `round`, `getRawArmorPoints`, `getArmorPoints`)
 *   - `Ceil.java:39,42` (`HALF_TON = 2.0`, `KILO = 1000.0`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `UnitUtil.java:844-851` (`getMaximumArmorTonnage` for support vehicles)
 *   - `ArmorAllocationView.java:243-264` (`getRawArmorPoints`, `available`, `wasted`)
 *   - `SVArmorTab.java:229-236,298` (`armorWeightPerPoint`, `TestEntity.getArmorPoints`)
 */

import {
  ceilVerifierHalfTon,
  isValidWeight,
  roundWeightToNearestKg,
} from '@/utils/physical/weightUtils';

import { isSmallSupportVehicle } from './engine';

/**
 * Weight per armor point (tons) for non-BAR uniform support vehicle armor:
 * `TestSupportVehicle.armorWeightPerPoint` (`TestSupportVehicle.java:635-638`,
 * `TestEntity.java:355-357`, `Ceil.java:42` at MegaMek `48fcb2f64`).
 */
export function getSupportNonBarArmorWeightPerPoint(
  pointsPerTon: number,
): number | undefined {
  if (!Number.isFinite(pointsPerTon) || pointsPerTon <= 0) {
    return undefined;
  }
  const perPoint = roundWeightToNearestKg(1 / pointsPerTon);
  return Number.isFinite(perPoint) && perPoint > 0 ? perPoint : undefined;
}

/**
 * Uncapped raw armor points purchased by `armorTonnage` of non-BAR uniform
 * support vehicle armor (`TestEntity.getRawArmorPoints`, `TestEntity.java:1130-1131`).
 */
export function computeSupportNonBarRawArmorPoints(
  armorTonnage: number,
  pointsPerTon: number,
): number {
  if (!isValidWeight(armorTonnage)) {
    return Number.NaN;
  }
  const perPoint = getSupportNonBarArmorWeightPerPoint(pointsPerTon);
  if (perPoint === undefined) {
    return Number.NaN;
  }
  return Math.floor(armorTonnage / perPoint);
}

/**
 * Available armor points capped at the vehicle's class maximum
 * (`TestEntity.getArmorPoints`, `TestEntity.java:1148-1154`).
 */
export function computeSupportNonBarAvailableArmorPoints(
  armorTonnage: number,
  pointsPerTon: number,
  maxArmorPoints: number,
): number | undefined {
  const rawPoints = computeSupportNonBarRawArmorPoints(
    armorTonnage,
    pointsPerTon,
  );
  if (!Number.isFinite(rawPoints) || !Number.isFinite(maxArmorPoints)) {
    return undefined;
  }
  return Math.min(rawPoints, maxArmorPoints);
}

/**
 * Maximum useful armor tonnage for non-BAR uniform support vehicle armor
 * (`UnitUtil.getMaximumArmorTonnage`, `UnitUtil.java:844-851` at MegaMekLab `62bf19360`):
 * `maxArmorPoints * armorWeightPerPoint`, rounded to kg for small support (`< 5 t`)
 * and ceiled to half-ton otherwise.
 */
export function computeSupportNonBarMaxUsefulArmorTonnage(
  maxArmorPoints: number,
  pointsPerTon: number,
  vehicleTonnage: number,
): number {
  if (!isValidWeight(maxArmorPoints) || !Number.isFinite(vehicleTonnage)) {
    return Number.NaN;
  }
  const perPoint = getSupportNonBarArmorWeightPerPoint(pointsPerTon);
  if (perPoint === undefined) {
    return Number.NaN;
  }
  const weight = maxArmorPoints * perPoint;
  return isSmallSupportVehicle(vehicleTonnage)
    ? roundWeightToNearestKg(weight)
    : ceilVerifierHalfTon(weight);
}
