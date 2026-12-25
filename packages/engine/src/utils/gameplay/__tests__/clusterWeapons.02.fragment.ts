/**
 * Cluster Weapons Tests
 *
 * Tests for BattleTech cluster hit table and cluster damage resolution.
 */

import { isStreakWeapon } from '../clusterWeapons';

describe('isStreakWeapon', () => {
  it('should return true for streak weapons', () => {
    expect(isStreakWeapon('streak-srm-2')).toBe(true);
    expect(isStreakWeapon('streak-srm-4')).toBe(true);
    expect(isStreakWeapon('streak-srm-6')).toBe(true);
    expect(isStreakWeapon('STREAK-SRM-4')).toBe(true);
  });

  it('should return false for non-streak weapons', () => {
    expect(isStreakWeapon('srm-6')).toBe(false);
    expect(isStreakWeapon('lrm-10')).toBe(false);
    expect(isStreakWeapon('medium-laser')).toBe(false);
  });
});
