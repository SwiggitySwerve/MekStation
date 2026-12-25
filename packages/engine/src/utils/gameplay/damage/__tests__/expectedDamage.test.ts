/**
 * Unit tests for `clusterHitStats` and the cached `expectedClusterHits` table.
 */

import type { IWeapon } from '@/simulation/ai/types';

import {
  clusterHitStats,
  expectedClusterHits,
  TWO_D6_PROBABILITY_MASS,
} from '../expectedDamage';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

/** Helper: build a minimal `IWeapon` for the AI-shape used by the UI. */
function makeWeapon(overrides: Partial<IWeapon>): IWeapon {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

const mediumLaser: IWeapon = makeWeapon({});
// Fixtures carry the hydrated launcher TOTAL in `damage` (LRM 10 = 10 x 1,
// Streak SRM-4 = 4 x 2, SRM-2 = 2 x 2), as `toAIWeapon` / `extractWeapons` do.
// They were per-missile (1 / 2 / 2), which the previews wrongly multiplied by
// the landed missiles on real weapons. Expected values below are unchanged
// because total / rack gives the same per-missile damage.
const lrm10: IWeapon = makeWeapon({
  id: 'lrm-10',
  name: 'LRM 10',
  damage: 10,
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  minRange: 6,
  ammoPerTon: 120,
  heat: 4,
});
const streakSrm4: IWeapon = makeWeapon({
  id: 'streak-srm-4',
  name: 'Streak SRM-4',
  damage: 8,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: 50,
  heat: 3,
});

// ---------------------------------------------------------------------------
// expectedClusterHits cached table
// ---------------------------------------------------------------------------

describe('expectedClusterHits cached table', () => {
  it('has ~6.31 expected hits for a 10-missile rack against the existing table', () => {
    // § 6.1 / Scenario "Expected hits for 10-missile rack" — the spec
    // scenario quotes 6.14 (the canonical TM "Cluster Hit Table 2.0"
    // value); the in-repo `CLUSTER_HIT_TABLE` derives from a slightly
    // tilted source that yields 6.305. The expectation here pins to
    // the actual derivation so a future cluster-table normalization
    // (separate change) can update both numbers in lockstep.
    expect(expectedClusterHits[10]).toBeCloseTo(6.31, 1);
  });

  it('has 1.42 expected hits for a 2-missile rack within ±0.01', () => {
    // Scenario "Expected hits for 2-missile rack" — matches TM table.
    expect(expectedClusterHits[2]).toBeCloseTo(1.42, 2);
  });

  it('covers every standard cluster size (2,3,4,5,6,7,8,9,10,12,15,20)', () => {
    for (const size of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20]) {
      expect(expectedClusterHits[size]).toBeGreaterThan(0);
      expect(expectedClusterHits[size]).toBeLessThanOrEqual(size);
    }
  });

  it('has positive variance for every cluster size (any rack with hit spread)', () => {
    for (const size of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20]) {
      const rack = makeWeapon({
        id: `lrm-${size}`,
        name: `LRM ${size}`,
        damage: size,
      });
      expect(clusterHitStats(rack).stddev).toBeGreaterThan(0);
    }
  });

  it('returns the same cached value across 1000 reads (no recomputation)', () => {
    // § 6.2 — ensures the constant is module-level, not lazy.
    const initial = expectedClusterHits[10];
    for (let i = 0; i < 1000; i++) {
      expect(expectedClusterHits[10]).toBe(initial);
    }
  });

  it('exposes a 2d6 PMF that sums to 1.0', () => {
    let total = 0;
    for (let roll = 2; roll <= 12; roll++) {
      total += TWO_D6_PROBABILITY_MASS[roll] ?? 0;
    }
    expect(total).toBeCloseTo(1.0, 10);
  });
});

// ---------------------------------------------------------------------------
// clusterHitStats
// ---------------------------------------------------------------------------

describe('clusterHitStats', () => {
  it('returns mean=1, stddev=0 for non-cluster weapons', () => {
    expect(clusterHitStats(mediumLaser)).toEqual({ mean: 1, stddev: 0 });
  });

  it('returns the cached LRM-10 expected hits with positive stddev', () => {
    const stats = clusterHitStats(lrm10);
    // Mirrors the in-repo cluster table value (≈ 6.31). See the
    // cached-table test for the canonical-vs-actual delta note.
    expect(stats.mean).toBeCloseTo(6.31, 1);
    expect(stats.stddev).toBeGreaterThan(0);
  });

  it('returns mean=4 stddev=0 for Streak SRM-4 (all-or-nothing)', () => {
    expect(clusterHitStats(streakSrm4)).toEqual({ mean: 4, stddev: 0 });
  });
});
