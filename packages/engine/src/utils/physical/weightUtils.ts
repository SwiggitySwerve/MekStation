/**
 * Weight Utilities
 *
 * Utilities for working with component weights per BattleTech rules.
 */

import { atTonnageBoundary } from './tonnage';

/**
 * Validate that a weight value is valid
 *
 * Weight must be a finite number >= 0
 *
 * @param weight - Weight value to validate
 * @returns True if weight is valid
 */
export function isValidWeight(weight: number): boolean {
  return Number.isFinite(weight) && weight >= 0;
}

/** Tons rounded to the nearest kilogram (MegaMek 48fcb2f64, RoundWeight.java:51–52). */
export function roundWeightToNearestKg(tons: number): number {
  return Math.round(tons * 1000) / 1000;
}

/**
 * MegaMek 48fcb2f64, RoundWeight.java:55-68,118-121. Remove gram
 * noise before applying a component ceiling. The final design calculation
 * rounds to kilograms instead and has its own sequence.
 */
export function ceilComponentTons(
  tons: number,
  increment: 'kilogram' | 'half-ton' | 'ton',
): number {
  const step =
    increment === 'kilogram' ? 1000 : increment === 'half-ton' ? 2 : 1;
  // Divide the integer gram count by the increment directly. Converting
  // through tons first turns an exact 2,007 kg into 2,007.0000000000002.
  return Math.ceil(roundWeightToGrams(tons) / (1_000_000 / step)) / step;
}

/**
 * Round weight to nearest 0.5 ton increment
 *
 * BattleTech uses half-ton increments for most component weights.
 *
 * @param weight - Weight value to round
 * @returns Weight rounded to nearest 0.5 ton
 */
export function roundToHalfTon(weight: number): number {
  if (!Number.isFinite(weight)) {
    return 0;
  }
  return Math.round(weight * 2) / 2;
}

/** Raw reference ceiling, including any Java-compatible binary64 artifacts.
 * MegaMek 48fcb2f64 TestEntity.java:339-349, TestSupportVehicle.java:754-764. */
export function ceilVerifierHalfTon(weight: number): number {
  return Math.ceil(weight * 2) / 2;
}

function snapHalfTon(weight: number): number {
  const nearest = roundToHalfTon(weight);
  return atTonnageBoundary(weight, nearest) ? nearest : weight;
}

/** Local ceilings and caps share the same narrow guard at exact half tons.
 * Rules that explicitly truncate to grams use ceilComponentTons instead. */
export function ceilToHalfTon(weight: number): number {
  return Number.isFinite(weight) ? ceilVerifierHalfTon(snapHalfTon(weight)) : 0;
}

export function floorToHalfTon(weight: number): number {
  return Number.isFinite(weight) ? Math.floor(snapHalfTon(weight) * 2) / 2 : 0;
}

/** Integer grams for MegaMek RoundWeight.truncate (RoundWeight.java:118). */
export function roundWeightToGrams(tons: number): number {
  return Math.round(tons * 1_000_000);
}
