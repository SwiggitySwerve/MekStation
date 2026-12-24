import type { IUnitGameState } from '@/types/gameplay';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import {
  initializeAmmoState,
  consumeAmmo,
  hasAmmoForWeapon,
  getFireableWeapons,
  resolveAmmoExplosion,
  getCASEProtection,
  getHeatAmmoExplosionTN,
  checkHeatAmmoExplosion,
  selectRandomAmmoBin,
  getTotalAmmo,
  getAmmoBinsAtLocation,
  findAvailableAmmoBin,
  isEnergyWeapon,
  normalizeAmmoWeaponType,
  type IAmmoConstructionData,
  caseProtectionForLocation,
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

function makeCaseUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    armor: {},
    structure: {},
    destroyedLocations: [],
    caseProtection: {},
    ...overrides,
  } as IUnitGameState;
}

const fixedDiceRoller = (value: number) => () => value;

// =============================================================================
// Task 6.3: Initialize Ammo State
// =============================================================================

describe('resolveAmmoExplosion', () => {
  it('calculates damage as remainingRounds × damagePerRound', () => {
    const ammoState = { 'bin-1': makeAmmoBin({ remainingRounds: 15 }) };
    const result = resolveAmmoExplosion(ammoState, 'bin-1', 10, 'none');

    expect(result!.totalDamage).toBe(150);
  });

  it('returns 0 damage for empty bin', () => {
    const ammoState = { 'bin-1': makeAmmoBin({ remainingRounds: 0 }) };
    const result = resolveAmmoExplosion(ammoState, 'bin-1', 10, 'none');

    expect(result!.totalDamage).toBe(0);
    expect(result!.binDestroyed).toBe(true);
  });

  it('returns null for non-existent bin', () => {
    const result = resolveAmmoExplosion({}, 'nonexistent', 10, 'none');
    expect(result).toBeNull();
  });

  it('marks bin as destroyed (0 rounds remaining)', () => {
    const ammoState = { 'bin-1': makeAmmoBin({ remainingRounds: 10 }) };
    const result = resolveAmmoExplosion(ammoState, 'bin-1', 10, 'none');

    expect(result!.updatedAmmoState['bin-1'].remainingRounds).toBe(0);
    expect(result!.binDestroyed).toBe(true);
  });

  it('SRM-6 explosion: 3 rounds × 12 damage = 36', () => {
    const ammoState = {
      'srm-1': makeAmmoBin({
        binId: 'srm-1',
        weaponType: 'SRM 6',
        remainingRounds: 3,
      }),
    };
    const result = resolveAmmoExplosion(ammoState, 'srm-1', 12, 'none');
    expect(result!.totalDamage).toBe(36);
  });
});

// =============================================================================
// Tasks 6.7, 6.8, 6.9: CASE Protection
// =============================================================================

describe('CASE-adjusted ammo explosion damage', () => {
  it('reports no protection when a location has no CASE entry', () => {
    const unit = makeCaseUnit();

    expect(caseProtectionForLocation(unit, 'right_torso')).toBe('none');
  });
});

// =============================================================================
// Task 6.10: Clan OmniMech Default CASE
// =============================================================================

describe('getCASEProtection', () => {
  it('returns none by default', () => {
    expect(getCASEProtection('right_torso')).toBe('none');
  });

  it('returns explicit CASE when configured', () => {
    expect(getCASEProtection('right_torso', { right_torso: 'case' })).toBe(
      'case',
    );
  });

  it('returns explicit CASE II when configured', () => {
    expect(getCASEProtection('right_torso', { right_torso: 'case_ii' })).toBe(
      'case_ii',
    );
  });

  it('Clan OmniMech gets default CASE in side torsos', () => {
    expect(getCASEProtection('left_torso', {}, true)).toBe('case');
    expect(getCASEProtection('right_torso', {}, true)).toBe('case');
  });

  it('Clan OmniMech does NOT get CASE in other locations', () => {
    expect(getCASEProtection('center_torso', {}, true)).toBe('none');
    expect(getCASEProtection('left_arm', {}, true)).toBe('none');
    expect(getCASEProtection('right_leg', {}, true)).toBe('none');
    expect(getCASEProtection('head', {}, true)).toBe('none');
  });

  it('explicit CASE II overrides Clan OmniMech default CASE', () => {
    expect(
      getCASEProtection('right_torso', { right_torso: 'case_ii' }, true),
    ).toBe('case_ii');
  });
});

// =============================================================================
// Heat-Induced Ammo Explosion
// =============================================================================
