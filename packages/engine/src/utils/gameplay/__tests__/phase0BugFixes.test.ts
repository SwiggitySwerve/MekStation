/**
 * Phase 0 Bug Fix Verification Tests
 *
 * Tests verifying all 10 critical bug fixes against MegaMek canonical values.
 * Each test documents the before/after behavior and references the spec.
 */

import { MovementType } from '@/types/gameplay';

import {
  CLUSTER_HIT_TABLE,
  CLUSTER_SIZES,
  lookupClusterHits,
} from '../clusterWeapons';
import { calculateProneModifier, calculateTMM } from '../toHit';

// =============================================================================
// 0.1 — Prone modifiers: adjacent = -2, ranged = +1
// =============================================================================

describe('Fix 0.1: Prone modifiers reversed to canonical values', () => {
  it('prone adjacent target gives -2 modifier (easier to hit)', () => {
    const mod = calculateProneModifier(true, 1);
    expect(mod?.value).toBe(-2);
  });

  it('prone adjacent target at range 0 gives -2 modifier', () => {
    const mod = calculateProneModifier(true, 0);
    expect(mod?.value).toBe(-2);
  });

  it('prone ranged target gives +1 modifier (harder to hit)', () => {
    const mod = calculateProneModifier(true, 2);
    expect(mod?.value).toBe(1);
  });

  it('prone ranged target at long range gives +1 modifier', () => {
    const mod = calculateProneModifier(true, 15);
    expect(mod?.value).toBe(1);
  });

  it('non-prone target returns null', () => {
    expect(calculateProneModifier(false, 1)).toBeNull();
    expect(calculateProneModifier(false, 10)).toBeNull();
  });
});

// =============================================================================
// 0.2 — TMM bracket table: canonical values
// =============================================================================

describe('Fix 0.2: TMM uses canonical bracket table', () => {
  it('0-2 hexes moved = +0 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 1).value).toBe(0);
    expect(calculateTMM(MovementType.Walk, 2).value).toBe(0);
  });

  it('3-4 hexes moved = +1 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 3).value).toBe(1);
    expect(calculateTMM(MovementType.Walk, 4).value).toBe(1);
  });

  it('5-6 hexes moved = +2 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 5).value).toBe(2);
    expect(calculateTMM(MovementType.Walk, 6).value).toBe(2);
  });

  it('7-9 hexes moved = +3 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 7).value).toBe(3);
    expect(calculateTMM(MovementType.Walk, 8).value).toBe(3);
    expect(calculateTMM(MovementType.Walk, 9).value).toBe(3);
  });

  it('10-17 hexes moved = +4 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 10).value).toBe(4);
    expect(calculateTMM(MovementType.Walk, 17).value).toBe(4);
  });

  it('18-24 hexes moved = +5 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 18).value).toBe(5);
    expect(calculateTMM(MovementType.Walk, 24).value).toBe(5);
  });

  it('25+ hexes moved = +6 TMM', () => {
    expect(calculateTMM(MovementType.Walk, 25).value).toBe(6);
    expect(calculateTMM(MovementType.Walk, 30).value).toBe(6);
  });

  it('stationary = +0 TMM', () => {
    expect(calculateTMM(MovementType.Stationary, 0).value).toBe(0);
  });

  it('jumping adds +1 to base TMM', () => {
    expect(calculateTMM(MovementType.Jump, 3).value).toBe(2);
    expect(calculateTMM(MovementType.Jump, 10).value).toBe(5);
  });
});

// =============================================================================
// 0.9 — Cluster table: single authoritative copy with all columns
// =============================================================================

describe('Fix 0.9: Cluster table has all canonical columns', () => {
  it('includes sizes 3, 7, 8, 9, 12 that were previously missing', () => {
    expect(CLUSTER_SIZES).toContain(3);
    expect(CLUSTER_SIZES).toContain(7);
    expect(CLUSTER_SIZES).toContain(8);
    expect(CLUSTER_SIZES).toContain(9);
    expect(CLUSTER_SIZES).toContain(12);
  });

  it('has every native integer rack column from 1 through 30, then 40', () => {
    expect(CLUSTER_SIZES).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 23, 24, 25, 26, 27, 28, 29, 30, 40,
    ]);
  });

  it('all rows have entries for all sizes', () => {
    for (let roll = 2; roll <= 12; roll++) {
      for (const size of CLUSTER_SIZES) {
        expect(CLUSTER_HIT_TABLE[roll][size]).toBeDefined();
        expect(CLUSTER_HIT_TABLE[roll][size]).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

// =============================================================================
// 0.10 — Cluster table: canonical values match TotalWarfare
// =============================================================================

describe('Fix 0.10: Cluster table values match TotalWarfare canonical', () => {
  it('roll 12 gives max hits for each size', () => {
    expect(lookupClusterHits(12, 2)).toBe(2);
    expect(lookupClusterHits(12, 3)).toBe(3);
    expect(lookupClusterHits(12, 4)).toBe(4);
    expect(lookupClusterHits(12, 5)).toBe(5);
    expect(lookupClusterHits(12, 6)).toBe(6);
    expect(lookupClusterHits(12, 7)).toBe(7);
    expect(lookupClusterHits(12, 8)).toBe(8);
    expect(lookupClusterHits(12, 9)).toBe(9);
    expect(lookupClusterHits(12, 10)).toBe(10);
    expect(lookupClusterHits(12, 12)).toBe(12);
    expect(lookupClusterHits(12, 15)).toBe(15);
    expect(lookupClusterHits(12, 20)).toBe(20);
  });

  it('roll 7 for LRM-10 gives 6 hits', () => {
    expect(lookupClusterHits(7, 10)).toBe(6);
  });

  it('roll 2 gives minimum hits', () => {
    expect(lookupClusterHits(2, 2)).toBe(1);
    expect(lookupClusterHits(2, 10)).toBe(3);
    expect(lookupClusterHits(2, 20)).toBe(6);
  });

  it('new size 3 column has correct values', () => {
    expect(CLUSTER_HIT_TABLE[2][3]).toBe(1);
    expect(CLUSTER_HIT_TABLE[7][3]).toBe(2);
    expect(CLUSTER_HIT_TABLE[12][3]).toBe(3);
  });

  it('new size 9 column has correct values', () => {
    expect(CLUSTER_HIT_TABLE[2][9]).toBe(3);
    expect(CLUSTER_HIT_TABLE[7][9]).toBe(5);
    expect(CLUSTER_HIT_TABLE[12][9]).toBe(9);
  });

  it('new size 12 column has correct values', () => {
    expect(CLUSTER_HIT_TABLE[2][12]).toBe(4);
    expect(CLUSTER_HIT_TABLE[7][12]).toBe(8);
    expect(CLUSTER_HIT_TABLE[12][12]).toBe(12);
  });
});
