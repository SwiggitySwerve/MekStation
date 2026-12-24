/**
 * Acquisition Roll Calculator
 *
 * Core mechanics for acquisition rolls:
 * - Target number calculation with modifier stacking
 * - 2d6 roll generation with injectable random for testing
 * - Complete acquisition roll with success/failure determination
 */

import {
  type AvailabilityRating,
  REGULAR_PART_TN,
  CONSUMABLE_TN,
  type IAcquisitionResult,
} from '@/types/campaign/acquisition/acquisitionTypes';

export type RandomFn = () => number;

export interface IAcquisitionModifier {
  readonly name: string;
  readonly value: number;
}

export function calculateAcquisitionTN(
  availability: AvailabilityRating,
  isConsumable: boolean,
  modifiers: readonly IAcquisitionModifier[],
): number {
  const baseTN = isConsumable
    ? CONSUMABLE_TN[availability]
    : REGULAR_PART_TN[availability];
  const totalMod = modifiers.reduce((sum, m) => sum + m.value, 0);
  return baseTN + totalMod;
}

/**
 * What the availability rating adds when a person's skill sets the number to
 * roll. MekHQ e7adc2c6f parts/Availability.java:50-70.
 */
const AVAILABILITY_MODIFIER: Readonly<Record<AvailabilityRating, number>> = {
  A: -4,
  B: -3,
  C: -2,
  D: -1,
  E: 0,
  F: 2,
  X: 5,
};

/**
 * What two dice must show. With a searcher's own `skillTarget` the availability
 * rating is a modifier and the fixed tables, consumable or not, are left out.
 */
export function acquisitionTarget(
  availability: AvailabilityRating,
  isConsumable: boolean,
  modifiers: readonly IAcquisitionModifier[],
  skillTarget?: number,
): number {
  return skillTarget === undefined
    ? calculateAcquisitionTN(availability, isConsumable, modifiers)
    : modifiers.reduce(
        (sum, m) => sum + m.value,
        skillTarget + AVAILABILITY_MODIFIER[availability],
      );
}

export function roll2d6(random: RandomFn = Math.random): number {
  const die1 = Math.floor(random() * 6) + 1;
  const die2 = Math.floor(random() * 6) + 1;
  return die1 + die2;
}

export function performAcquisitionRoll(
  requestId: string,
  availability: AvailabilityRating,
  isConsumable: boolean,
  modifiers: readonly IAcquisitionModifier[],
  random: RandomFn = Math.random,
  skillTarget?: number,
): IAcquisitionResult {
  const targetNumber = acquisitionTarget(
    availability,
    isConsumable,
    modifiers,
    skillTarget,
  );
  const roll = roll2d6(random);
  const margin = roll - targetNumber;
  const success = roll >= targetNumber;

  return {
    requestId,
    success,
    roll,
    targetNumber,
    margin,
    transitDays: 0,
    modifiers,
  };
}
