/**
 * Acquisition Types Tests
 *
 * Tests for AvailabilityRating enum, TN lookup tables, and acquisition interfaces.
 * Uses TDD approach: RED → GREEN → REFACTOR
 */

import {
  AvailabilityRating,
  REGULAR_PART_TN,
  CONSUMABLE_TN,
} from '../acquisitionTypes';

describe('acquisition target numbers', () => {
  // rating, regular part TN, consumable TN
  it.each([
    [AvailabilityRating.A, 3, 2],
    [AvailabilityRating.B, 4, 3],
    [AvailabilityRating.C, 6, 4],
    [AvailabilityRating.D, 8, 6],
    [AvailabilityRating.E, 10, 8],
    [AvailabilityRating.F, 11, 10],
    [AvailabilityRating.X, 13, 13],
  ])('rating %s', (rating, regular, consumable) => {
    expect(REGULAR_PART_TN[rating]).toBe(regular);
    expect(CONSUMABLE_TN[rating]).toBe(consumable);
  });

  it('should have all 7 ratings', () => {
    expect(Object.keys(REGULAR_PART_TN)).toHaveLength(7);
  });
});
