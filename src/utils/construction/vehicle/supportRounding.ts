import {
  ceilComponentTons,
  ceilToHalfTon,
  roundWeightToGrams,
} from '@/utils/physical/weightUtils';

import { isSmallSupportVehicle } from './engine';

export { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

/** TestSupportVehicle.java:754-764: only small support rounds away gram noise. */
export function ceilSupportWeight(weight: number, tonnage: number): number {
  return isSmallSupportVehicle(tonnage)
    ? Math.ceil(roundWeightToGrams(weight) / 1000) / 1000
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
