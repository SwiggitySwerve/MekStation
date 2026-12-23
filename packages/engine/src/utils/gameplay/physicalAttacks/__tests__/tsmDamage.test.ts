/**
 * Triple Strength Myomer doubles the rounded damage, not the tonnage
 * (MegaMek 48fcb2f64 PunchAttackAction.java:395-425,
 * KickAttackAction.java:111-133, ClubAttackAction.java:114-198).
 */
import type { IPhysicalAttackInput, PhysicalAttackType } from '../types';

import { buildDefaultComponentDamageState } from '../../componentDamage';
import { calculatePhysicalDamage } from '../damage';

function damage(
  attackType: PhysicalAttackType,
  overrides: Partial<IPhysicalAttackInput> = {},
): number {
  return calculatePhysicalDamage({
    attackerTonnage: 75,
    pilotingSkill: 5,
    componentDamage: buildDefaultComponentDamageState(),
    attackType,
    hasTSM: true,
    heat: 9,
    ...overrides,
  }).targetDamage;
}

describe('TSM melee damage, 75 tons', () => {
  it.each<[PhysicalAttackType, number]>([
    ['punch', 16],
    ['kick', 30],
    ['hatchet', 30],
    ['sword', 18],
    ['mace', 38],
    ['lance', 30],
    ['retractable-blade', 16],
    ['flail', 9],
    ['wrecking-ball', 8],
  ])('%s does %i', (attackType, expected) => {
    expect(damage(attackType)).toBe(expected);
  });

  it('doubles a claw punch after rounding', () => {
    expect(damage('punch', { arm: 'right', rightArmHasClaw: true })).toBe(22);
  });

  it('is dormant at heat 8', () => {
    expect(damage('punch', { heat: 8 })).toBe(8);
  });

  it('industrial myomer doubles at any heat', () => {
    expect(
      damage('punch', { hasTSM: false, hasIndustrialTSM: true, heat: 0 }),
    ).toBe(16);
  });
});
