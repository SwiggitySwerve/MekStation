import type { IAmmoConstructionData } from '@/types/gameplay/AmmoTypes';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import {
  initializeAmmoState,
  consumeAmmo,
  hasAmmoForWeapon,
  getTotalAmmo,
  isEnergyWeapon,
  resolveBattleMechAmmoExplosionPilotDamage,
} from '../ammoTracking';

// =============================================================================
// Test Helpers
// =============================================================================

function makeAmmoBin(overrides: Partial<IAmmoSlotState> = {}): IAmmoSlotState {
  return {
    binId: 'bin-1',
    weaponType: 'AC/10',
    location: 'right_torso',
    remainingRounds: 10,
    maxRounds: 10,
    isExplosive: true,
    ...overrides,
  };
}

function makeConstructionData(
  overrides: Partial<IAmmoConstructionData> = {},
): IAmmoConstructionData {
  return {
    binId: 'bin-1',
    weaponType: 'AC/10',
    location: 'right_torso',
    maxRounds: 10,
    damagePerRound: 10,
    isExplosive: true,
    ...overrides,
  };
}

// =============================================================================
// Task 6.3: Initialize Ammo State
// =============================================================================

// =============================================================================
// Utility Functions
// =============================================================================

describe('getTotalAmmo', () => {
  it('sums rounds across all bins of a weapon type', () => {
    const ammoState = {
      'bin-1': makeAmmoBin({ binId: 'bin-1', remainingRounds: 5 }),
      'bin-2': makeAmmoBin({ binId: 'bin-2', remainingRounds: 3 }),
      'bin-3': makeAmmoBin({
        binId: 'bin-3',
        weaponType: 'SRM 6',
        remainingRounds: 10,
      }),
    };
    expect(getTotalAmmo(ammoState, 'AC/10')).toBe(8);
    expect(getTotalAmmo(ammoState, 'SRM 6')).toBe(10);
    expect(getTotalAmmo(ammoState, 'LRM 20')).toBe(0);
  });
});

describe('isEnergyWeapon', () => {
  it('identifies energy weapons', () => {
    expect(isEnergyWeapon('Medium Laser')).toBe(true);
    expect(isEnergyWeapon('Large Pulse Laser')).toBe(true);
    expect(isEnergyWeapon('PPC')).toBe(true);
    expect(isEnergyWeapon('ER PPC')).toBe(true);
    expect(isEnergyWeapon('Flamer')).toBe(true);
  });

  it('identifies ballistic/missile weapons as non-energy', () => {
    expect(isEnergyWeapon('AC/10')).toBe(false);
    expect(isEnergyWeapon('LRM 20')).toBe(false);
    expect(isEnergyWeapon('SRM 6')).toBe(false);
    expect(isEnergyWeapon('Machine Gun')).toBe(false);
    expect(isEnergyWeapon('Gauss Rifle')).toBe(false);
  });

  it('treats MegaMek plasma AmmoWeapon families as ammo-fed despite energy flags', () => {
    expect(isEnergyWeapon('Plasma Cannon (Clan)')).toBe(false);
    expect(isEnergyWeapon('CLPlasmaCannon')).toBe(false);
    expect(isEnergyWeapon('Plasma Rifle')).toBe(false);
    expect(isEnergyWeapon('ISPlasmaRifle')).toBe(false);
  });
});

// =============================================================================
// Integration: Ammo Consumption Flow
// =============================================================================

describe('full ammo consumption flow', () => {
  it('consumes from first bin until empty, then switches to second', () => {
    const constructionData: IAmmoConstructionData[] = [
      makeConstructionData({ binId: 'ac10-1', maxRounds: 2 }),
      makeConstructionData({ binId: 'ac10-2', maxRounds: 5 }),
    ];

    let ammoState = initializeAmmoState(constructionData);
    expect(getTotalAmmo(ammoState, 'AC/10')).toBe(7);

    // Shot 1: from bin 1
    let result = consumeAmmo(ammoState, 'unit-1', 'AC/10')!;
    ammoState = result.updatedAmmoState;
    expect(result.event.binId).toBe('ac10-1');
    expect(ammoState['ac10-1'].remainingRounds).toBe(1);

    // Shot 2: from bin 1 (last round)
    result = consumeAmmo(ammoState, 'unit-1', 'AC/10')!;
    ammoState = result.updatedAmmoState;
    expect(result.event.binId).toBe('ac10-1');
    expect(ammoState['ac10-1'].remainingRounds).toBe(0);

    // Shot 3: bin 1 empty, switches to bin 2
    result = consumeAmmo(ammoState, 'unit-1', 'AC/10')!;
    ammoState = result.updatedAmmoState;
    expect(result.event.binId).toBe('ac10-2');
    expect(ammoState['ac10-2'].remainingRounds).toBe(4);
  });

  it('weapon cannot fire when all bins depleted', () => {
    let ammoState = initializeAmmoState([
      makeConstructionData({ binId: 'ac10-1', maxRounds: 1 }),
    ]);

    expect(hasAmmoForWeapon(ammoState, 'AC/10')).toBe(true);

    const result = consumeAmmo(ammoState, 'unit-1', 'AC/10')!;
    ammoState = result.updatedAmmoState;

    expect(hasAmmoForWeapon(ammoState, 'AC/10')).toBe(false);
    expect(consumeAmmo(ammoState, 'unit-1', 'AC/10')).toBeNull();
  });
});

describe('resolveBattleMechAmmoExplosionPilotDamage', () => {
  it('applies the default BattleMech ammo-explosion pilot damage', () => {
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        caseProtection: 'none',
      }),
    ).toBe(2);
  });

  it('reduces ammo-explosion pilot damage for Iron Man and Pain Resistance', () => {
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        pilotAbilities: ['iron-man'],
      }),
    ).toBe(1);
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        pilotAbilities: ['pain_resistance'],
      }),
    ).toBe(1);
  });

  it('does not apply the local Iron Will alias to source-backed Iron Man ammo-explosion relief', () => {
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        pilotAbilities: ['iron-will'],
      }),
    ).toBe(2);
  });

  it('suppresses ammo-explosion pilot damage with artificial pain shunt', () => {
    expect(
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        pilotAbilities: ['artificial_pain_shunt'],
      }),
    ).toBe(0);
  });

  it('gives the pilot both hits when CASE or CASE II protects the location', () => {
    for (const caseProtection of ['case', 'case_ii'] as const) {
      expect(
        resolveBattleMechAmmoExplosionPilotDamage({
          totalDamage: 100,
          caseProtection,
        }),
      ).toBe(2);
    }
  });

  it('gives one hit with CASE only under the optional CASE pilot rule', () => {
    const pilotHits = (caseProtection: 'none' | 'case' | 'case_ii') =>
      resolveBattleMechAmmoExplosionPilotDamage({
        totalDamage: 100,
        caseProtection,
        advancedCasePilotDamage: true,
      });

    expect([
      pilotHits('none'),
      pilotHits('case'),
      pilotHits('case_ii'),
    ]).toEqual([2, 1, 1]);
  });
});
