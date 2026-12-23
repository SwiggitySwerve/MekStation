/**
 * Stealth armor is on while the unit's own ECM suite works
 * (MegaMek 48fcb2f64 Mek.java:4251-4266, HeatResolver.java:365-367).
 */
import type { IUnitGameState } from '@/types/gameplay';

import {
  electronicWarfareFromUnits,
  isStealthArmorActive,
} from '../electronicWarfare';
import { createInitialUnitState } from '../gameState/initialization';
import { stealthArmorHeat } from '../heat';
import { buildWeaponAttackTargetToHitState } from '../toHit/stateHydration';
import { turnUnit } from './sequencedRoster';

function stealthUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    ...createInitialUnitState(turnUnit('p'), { q: 0, r: 0 }),
    unitType: 'BattleMech',
    hasStealthArmor: true,
    ecmSuites: [{ type: 'guardian', sourceEquipmentId: 'guardian-ecm' }],
    ...overrides,
  };
}

describe('stealth armor', () => {
  it('costs heat, hides the unit and keeps its ECM to itself', () => {
    const unit = stealthUnit();

    expect(isStealthArmorActive(unit)).toBe(true);
    expect(stealthArmorHeat(unit)).toBe(10);
    expect(
      buildWeaponAttackTargetToHitState(unit, false).stealthArmorActive,
    ).toBe(true);
    expect(electronicWarfareFromUnits({ p: unit }).ecmSuites).toEqual([]);
  });

  it.each([
    ['the unit has no ECM suite', { ecmSuites: [] }],
    ['the unit is shut down', { shutdown: true }],
    ['the armor is not stealth armor', { hasStealthArmor: false }],
  ])('is off when %s', (_reason, overrides) => {
    const unit = stealthUnit(overrides);

    expect(isStealthArmorActive(unit)).toBe(false);
    expect(stealthArmorHeat(unit)).toBe(0);
  });

  it('makes no heat on a vehicle', () => {
    const unit = stealthUnit({ unitType: 'Vehicle' });

    expect(isStealthArmorActive(unit)).toBe(true);
    expect(stealthArmorHeat(unit)).toBe(0);
  });
});
