import { describe, expect, it } from '@jest/globals';

import {
  calculateHeatModifier,
  calculateMinimumRangeModifier,
  calculateProneModifier,
} from './toHit.test-helpers';

describe('calculateHeatModifier', () => {
  // Both sides of each heat threshold, and one far past the last.
  it.each([
    ['+0', 0, 0],
    ['+0', 7, 0],
    ['+1', 8, 1],
    ['+1', 12, 1],
    ['+2', 13, 2],
    ['+2', 16, 2],
    ['+3', 17, 3],
    ['+3', 23, 3],
    ['+4', 24, 4],
    ['+4', 30, 4],
  ])('should return %s for heat %i', (_penalty, heat, value) => {
    expect(calculateHeatModifier(heat).value).toBe(value);
  });

  it('should have "No heat penalty" description for heat 0', () => {
    const modifier = calculateHeatModifier(0);
    expect(modifier.description?.toLowerCase()).toContain('no heat');
  });

  it('should set source to "heat"', () => {
    const modifier = calculateHeatModifier(5);
    expect(modifier.source).toBe('heat');
  });

  it('should include heat value in description for non-zero heat', () => {
    const modifier = calculateHeatModifier(10);
    expect(modifier.description).toContain('10');
  });
});

describe('calculateMinimumRangeModifier', () => {
  describe('no minimum range', () => {
    it('should return null when minRange is 0', () => {
      const modifier = calculateMinimumRangeModifier(1, 0);
      expect(modifier).toBeNull();
    });

    it('should return null when minRange is negative', () => {
      const modifier = calculateMinimumRangeModifier(1, -1);
      expect(modifier).toBeNull();
    });
  });

  describe('target outside minimum range', () => {
    it('should return +1 when range equals minRange', () => {
      const modifier = calculateMinimumRangeModifier(3, 3);
      expect(modifier?.value).toBe(1);
    });

    it('should return null when range exceeds minRange', () => {
      const modifier = calculateMinimumRangeModifier(5, 3);
      expect(modifier).toBeNull();
    });
  });

  describe('target inside minimum range', () => {
    it('should return +1 for 1 hex under minimum', () => {
      const modifier = calculateMinimumRangeModifier(2, 3);
      expect(modifier?.value).toBe(2);
    });

    it('should return +4 for 3 hexes under minimum plus the canonical +1', () => {
      const modifier = calculateMinimumRangeModifier(0, 3);
      expect(modifier?.value).toBe(4);
    });

    it('should return +6 for LRM with minRange 6 at range 1', () => {
      const modifier = calculateMinimumRangeModifier(1, 6);
      expect(modifier?.value).toBe(6);
    });
  });

  it('should set source "range" and name "Minimum Range"', () => {
    expect(calculateMinimumRangeModifier(1, 3)).toMatchObject({
      source: 'range',
      name: 'Minimum Range',
    });
  });

  it('should include minimum range value in description', () => {
    const modifier = calculateMinimumRangeModifier(1, 6);
    expect(modifier?.description).toContain('6');
  });
});

describe('calculateProneModifier', () => {
  describe('target prone at close range (adjacent)', () => {
    it('should return -2 for prone target at range 0', () => {
      const modifier = calculateProneModifier(true, 0);
      expect(modifier?.value).toBe(-2);
    });

    it('should include "close range" in description', () => {
      const modifier = calculateProneModifier(true, 1);
      expect(modifier?.description?.toLowerCase()).toContain('close');
    });
  });

  describe('target prone at range', () => {
    it('should include "at range" in description', () => {
      const modifier = calculateProneModifier(true, 5);
      expect(modifier?.description?.toLowerCase()).toContain('range');
    });
  });

  it('should set source to "other"', () => {
    const modifier = calculateProneModifier(true, 1);
    expect(modifier?.source).toBe('other');
  });
});
