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

describe('AvailabilityRating', () => {
  it('should have exactly 7 values (A through X)', () => {
    const values = Object.values(AvailabilityRating);
    expect(values).toHaveLength(7);
  });

  it('should have value A', () => {
    expect(AvailabilityRating.A).toBe('A');
  });

  it('should have value B', () => {
    expect(AvailabilityRating.B).toBe('B');
  });

  it('should have value C', () => {
    expect(AvailabilityRating.C).toBe('C');
  });

  it('should have value D', () => {
    expect(AvailabilityRating.D).toBe('D');
  });

  it('should have value E', () => {
    expect(AvailabilityRating.E).toBe('E');
  });

  it('should have value F', () => {
    expect(AvailabilityRating.F).toBe('F');
  });

  it('should have value X', () => {
    expect(AvailabilityRating.X).toBe('X');
  });
});

describe('REGULAR_PART_TN', () => {
  it('should have TN 3 for rating A', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.A]).toBe(3);
  });

  it('should have TN 4 for rating B', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.B]).toBe(4);
  });

  it('should have TN 6 for rating C', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.C]).toBe(6);
  });

  it('should have TN 8 for rating D', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.D]).toBe(8);
  });

  it('should have TN 10 for rating E', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.E]).toBe(10);
  });

  it('should have TN 11 for rating F', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.F]).toBe(11);
  });

  it('should have TN 13 for rating X', () => {
    expect(REGULAR_PART_TN[AvailabilityRating.X]).toBe(13);
  });

  it('should have all 7 ratings', () => {
    expect(Object.keys(REGULAR_PART_TN)).toHaveLength(7);
  });
});

describe('CONSUMABLE_TN', () => {
  it('should have TN 2 for rating A', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.A]).toBe(2);
  });

  it('should have TN 3 for rating B', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.B]).toBe(3);
  });

  it('should have TN 4 for rating C', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.C]).toBe(4);
  });

  it('should have TN 6 for rating D', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.D]).toBe(6);
  });

  it('should have TN 8 for rating E', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.E]).toBe(8);
  });

  it('should have TN 10 for rating F', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.F]).toBe(10);
  });

  it('should have TN 13 for rating X', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.X]).toBe(13);
  });

  it('should have all 7 ratings', () => {
    expect(Object.keys(CONSUMABLE_TN)).toHaveLength(7);
  });

  it('should be easier than regular parts for most ratings', () => {
    expect(CONSUMABLE_TN[AvailabilityRating.A]).toBeLessThan(
      REGULAR_PART_TN[AvailabilityRating.A],
    );
    expect(CONSUMABLE_TN[AvailabilityRating.D]).toBeLessThan(
      REGULAR_PART_TN[AvailabilityRating.D],
    );
    expect(CONSUMABLE_TN[AvailabilityRating.F]).toBeLessThan(
      REGULAR_PART_TN[AvailabilityRating.F],
    );
  });
});
