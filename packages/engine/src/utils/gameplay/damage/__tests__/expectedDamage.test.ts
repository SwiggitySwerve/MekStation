import type { IWeapon } from '@/simulation/ai/types';

import {
  clusterHitStats,
  expectedClusterHits,
  TWO_D6_PROBABILITY_MASS,
} from '../expectedDamage';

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
// Fixtures carry the whole rack in `damage`: LRM 10 = 10 x 1, Streak SRM-4 = 4 x 2.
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
  ammoPerTon: 50,
});

describe('expectedClusterHits cached table', () => {
  it('has ~6.31 expected hits for a 10-missile rack against the existing table', () => {
    // 227/36 (about 6.31): the rack-10 row of `clusterWeapons/hitTable.ts`
    // (Compute.java:164-195 at the pin) weighted by the 2d6 odds.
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

  it('exposes a 2d6 PMF that sums to 1.0', () => {
    let total = 0;
    for (let roll = 2; roll <= 12; roll++) {
      total += TWO_D6_PROBABILITY_MASS[roll] ?? 0;
    }
    expect(total).toBeCloseTo(1.0, 10);
  });
});

describe('clusterHitStats', () => {
  it('returns mean=1, stddev=0 for non-cluster weapons', () => {
    expect(clusterHitStats(mediumLaser)).toEqual({ mean: 1, stddev: 0 });
  });

  it('returns the cached LRM-10 expected hits with positive stddev', () => {
    const stats = clusterHitStats(lrm10);
    expect(stats.mean).toBeCloseTo(6.31, 1);
    expect(stats.stddev).toBeGreaterThan(0);
  });

  it('returns mean=4 stddev=0 for Streak SRM-4 (all-or-nothing)', () => {
    expect(clusterHitStats(streakSrm4)).toEqual({ mean: 4, stddev: 0 });
  });
});
