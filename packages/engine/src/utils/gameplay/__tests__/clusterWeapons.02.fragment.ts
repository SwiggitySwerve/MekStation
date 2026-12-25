/**
 * Cluster Weapons Tests
 *
 * Tests for BattleTech cluster hit table and cluster damage resolution.
 */

import {
  FiringArc,
  type IWeaponAttack,
  WeaponCategory,
} from '@/types/gameplay';

import { isStreakWeapon, resolveStreakAttack } from '../clusterWeapons';

// =============================================================================
// Test Fixtures
// =============================================================================

function createClusterWeapon(
  overrides: Partial<IWeaponAttack> = {},
): IWeaponAttack {
  return {
    weaponId: 'lrm-10',
    weaponName: 'LRM-10',
    damage: 1,
    heat: 4,
    category: WeaponCategory.MISSILE,
    minRange: 6,
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    isCluster: true,
    clusterSize: 10,
    ...overrides,
  };
}

// =============================================================================
// Cluster Hit Table Tests
// =============================================================================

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

describe('resolveStreakAttack', () => {
  it('should throw for weapon without cluster size', () => {
    const weapon = createClusterWeapon({ clusterSize: undefined });

    expect(() => resolveStreakAttack(weapon, FiringArc.Front)).toThrow(
      'has no cluster size',
    );
  });

  it('should have all missiles hit', () => {
    const weapon = createClusterWeapon({
      weaponId: 'streak-srm-6',
      weaponName: 'Streak SRM-6',
      clusterSize: 6,
      damage: 2,
    });
    const result = resolveStreakAttack(weapon, FiringArc.Front);

    expect(result.hitsScored).toBe(6);
    expect(result.hitDistribution).toHaveLength(6);
  });

  it('should calculate total damage correctly', () => {
    const weapon = createClusterWeapon({
      clusterSize: 4,
      damage: 2,
    });
    const result = resolveStreakAttack(weapon, FiringArc.Front);

    expect(result.totalDamage).toBe(4 * 2); // 4 missiles * 2 damage each
  });

  it('should have a perfect cluster roll (12)', () => {
    const weapon = createClusterWeapon({ clusterSize: 6 });
    const result = resolveStreakAttack(weapon, FiringArc.Front);

    expect(result.clusterRoll.total).toBe(12);
    expect(result.clusterRoll.isBoxcars).toBe(true);
  });
});
