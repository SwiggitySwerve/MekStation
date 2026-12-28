import { MovementType } from '@/types/gameplay';

import {
  CLUSTER_HIT_TABLE,
  CLUSTER_SIZES,
  lookupClusterHits,
} from '../clusterWeapons';
import { calculateTMM } from '../toHit';

// =============================================================================
// 0.2 — TMM bracket table: canonical values
// =============================================================================

describe('Fix 0.2: TMM uses canonical bracket table', () => {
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
  it('has every native integer rack column from 1 through 30, then 40', () => {
    // Sizes 3, 7, 8, 9 and 12 were previously missing.
    expect(CLUSTER_SIZES).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 23, 24, 25, 26, 27, 28, 29, 30, 40,
    ]);
  });

  it('all rows have entries for all sizes', () => {
    for (let roll = 2; roll <= 12; roll++) {
      for (const size of CLUSTER_SIZES) {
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
    for (const size of CLUSTER_SIZES) {
      expect(lookupClusterHits(12, size)).toBe(size);
    }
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
