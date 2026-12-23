import {
  ceilComponentTons,
  ceilToHalfTon,
  ceilVerifierHalfTon,
  isValidWeight,
  roundWeightToGrams,
} from '@/utils/physical/weightUtils';

import { isSmallSupportVehicle } from './engine';

export { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

/** TestSupportVehicle.java:754-764: only small support rounds away gram noise. */
export function ceilSupportWeight(weight: number, tonnage: number): number {
  return isSmallSupportVehicle(tonnage)
    ? Math.ceil(roundWeightToGrams(weight) / 1000) / 1000
    : ceilVerifierHalfTon(weight);
}

/**
 * Support components use the same increments as TestSupportVehicle.java:754-764
 * (MegaMek 48fcb2f64). Protect exact half tons from multiplication noise
 * while retaining the raw final verifier calculation for comparison.
 */
export function ceilSupportComponent(weight: number, tonnage: number): number {
  if (!isValidWeight(weight) || !isValidWeight(tonnage)) return NaN;
  return isSmallSupportVehicle(tonnage)
    ? ceilSupportWeight(weight, tonnage)
    : ceilToHalfTon(weight);
}

/** RoundWeight.STANDARD (RoundWeight.java:58-68), with gram truncation. */
export function roundSupportComponentWeight(
  weight: number,
  tonnage: number,
  kilograms = isSmallSupportVehicle(tonnage),
): number {
  return ceilComponentTons(weight, kilograms ? 'kilogram' : 'half-ton');
}
