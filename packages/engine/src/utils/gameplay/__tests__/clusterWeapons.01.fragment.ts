/**
 * Cluster Weapons Tests
 *
 * Tests for BattleTech cluster hit table and cluster damage resolution.
 */

import {
  CLUSTER_HIT_TABLE,
  CLUSTER_SIZES,
  getNearestClusterSize,
  lookupClusterHits,
  CLUSTER_WEAPON_SIZES,
  getClusterSizeForWeapon,
} from '../clusterWeapons';

// =============================================================================
// Cluster Hit Table Tests
// =============================================================================

describe('CLUSTER_HIT_TABLE', () => {
  it('should have entries for all valid 2d6 rolls (2-12)', () => {
    for (let roll = 2; roll <= 12; roll++) {
      expect(CLUSTER_HIT_TABLE[roll]).toBeDefined();
    }
  });

  it('should have entries for all standard cluster sizes', () => {
    const expectedSizes = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];
    for (const roll of Object.keys(CLUSTER_HIT_TABLE).map(Number)) {
      for (const size of expectedSizes) {
        expect(CLUSTER_HIT_TABLE[roll][size]).toBeDefined();
      }
    }
  });

  it('should have increasing hits for higher rolls', () => {
    // For any cluster size, roll 12 should give max hits
    expect(CLUSTER_HIT_TABLE[12][10]).toBeGreaterThanOrEqual(
      CLUSTER_HIT_TABLE[2][10],
    );
    expect(CLUSTER_HIT_TABLE[12][20]).toBeGreaterThanOrEqual(
      CLUSTER_HIT_TABLE[2][20],
    );
  });

  it('should have correct maximum hits for cluster size 20', () => {
    expect(CLUSTER_HIT_TABLE[11][20]).toBe(20);
    expect(CLUSTER_HIT_TABLE[12][20]).toBe(20);
  });

  it('should have minimum hits even on roll of 2', () => {
    expect(CLUSTER_HIT_TABLE[2][2]).toBeGreaterThanOrEqual(1);
    expect(CLUSTER_HIT_TABLE[2][10]).toBeGreaterThanOrEqual(1);
  });
});

describe('CLUSTER_SIZES', () => {
  it('should contain standard cluster sizes', () => {
    expect(CLUSTER_SIZES).toContain(2);
    expect(CLUSTER_SIZES).toContain(5);
    expect(CLUSTER_SIZES).toContain(10);
    expect(CLUSTER_SIZES).toContain(20);
  });

  it('should be in ascending order', () => {
    for (let i = 1; i < CLUSTER_SIZES.length; i++) {
      expect(CLUSTER_SIZES[i]).toBeGreaterThan(CLUSTER_SIZES[i - 1]);
    }
  });
});

// =============================================================================
// Cluster Size Lookup Tests
// =============================================================================

describe('getNearestClusterSize', () => {
  it('should return exact sizes for racks 1 and 2', () => {
    expect(getNearestClusterSize(1)).toBe(1);
    expect(getNearestClusterSize(2)).toBe(2);
  });

  it('should return correct size for exact matches', () => {
    expect(getNearestClusterSize(4)).toBe(4);
    expect(getNearestClusterSize(5)).toBe(5);
    expect(getNearestClusterSize(6)).toBe(6);
    expect(getNearestClusterSize(10)).toBe(10);
    expect(getNearestClusterSize(15)).toBe(15);
    expect(getNearestClusterSize(20)).toBe(20);
  });

  it('should return exact sizes now that all columns exist', () => {
    expect(getNearestClusterSize(3)).toBe(3);
    expect(getNearestClusterSize(7)).toBe(7);
    expect(getNearestClusterSize(8)).toBe(8);
    expect(getNearestClusterSize(9)).toBe(9);
    expect(getNearestClusterSize(12)).toBe(12);
    expect(getNearestClusterSize(14)).toBe(14);
    expect(getNearestClusterSize(18)).toBe(18);
  });

  it('should return the tabulated 21-30 and 40 columns exactly', () => {
    expect(getNearestClusterSize(25)).toBe(25);
    expect(getNearestClusterSize(30)).toBe(30);
    expect(getNearestClusterSize(40)).toBe(40);
  });

  it('should return 20 for untabulated sizes > 20', () => {
    expect(getNearestClusterSize(35)).toBe(20);
    expect(getNearestClusterSize(41)).toBe(20);
    expect(getNearestClusterSize(100)).toBe(20);
  });
});

describe('lookupClusterHits', () => {
  it('should return correct hits for standard rolls', () => {
    expect(lookupClusterHits(7, 10)).toBe(6);
    expect(lookupClusterHits(12, 10)).toBe(10);
    expect(lookupClusterHits(2, 10)).toBe(3);
  });

  it('should return exact values for now-supported sizes', () => {
    // Size 8 now has its own column
    expect(lookupClusterHits(7, 8)).toBe(CLUSTER_HIT_TABLE[7][8]);
  });

  it('should clamp out-of-range rolls', () => {
    // Roll < 2 should use 2
    expect(lookupClusterHits(1, 10)).toBe(CLUSTER_HIT_TABLE[2][10]);
    // Roll > 12 should use 12
    expect(lookupClusterHits(15, 10)).toBe(CLUSTER_HIT_TABLE[12][10]);
  });
});

// =============================================================================
// Cluster Weapon Definitions Tests
// =============================================================================

describe('CLUSTER_WEAPON_SIZES', () => {
  it('should have correct LRM sizes', () => {
    expect(CLUSTER_WEAPON_SIZES['lrm-5']).toBe(5);
    expect(CLUSTER_WEAPON_SIZES['lrm-10']).toBe(10);
    expect(CLUSTER_WEAPON_SIZES['lrm-15']).toBe(15);
    expect(CLUSTER_WEAPON_SIZES['lrm-20']).toBe(20);
  });

  it('should have correct SRM sizes', () => {
    expect(CLUSTER_WEAPON_SIZES['srm-2']).toBe(2);
    expect(CLUSTER_WEAPON_SIZES['srm-4']).toBe(4);
    expect(CLUSTER_WEAPON_SIZES['srm-6']).toBe(6);
  });

  it('should have LB-X autocannon sizes', () => {
    expect(CLUSTER_WEAPON_SIZES['lb-2-x']).toBe(2);
    expect(CLUSTER_WEAPON_SIZES['lb-5-x']).toBe(5);
    expect(CLUSTER_WEAPON_SIZES['lb-10-x']).toBe(10);
    expect(CLUSTER_WEAPON_SIZES['lb-20-x']).toBe(20);
  });
});

describe('getClusterSizeForWeapon', () => {
  it('should return correct size for known weapons', () => {
    expect(getClusterSizeForWeapon('lrm-10')).toBe(10);
    expect(getClusterSizeForWeapon('srm-6')).toBe(6);
  });

  it('should be case-insensitive', () => {
    expect(getClusterSizeForWeapon('LRM-10')).toBe(10);
    expect(getClusterSizeForWeapon('LRM-10')).toBe(10);
  });

  it('should return undefined for unknown weapons', () => {
    expect(getClusterSizeForWeapon('medium-laser')).toBeUndefined();
    expect(getClusterSizeForWeapon('unknown-weapon')).toBeUndefined();
  });
});
