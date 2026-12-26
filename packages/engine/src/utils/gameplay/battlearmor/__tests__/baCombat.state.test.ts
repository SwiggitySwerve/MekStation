/**
 * Tests for BA squad state helpers: initial-state population, dead-trooper
 * retention and damage-level thresholds.
 */

import { describe, expect, it } from '@jest/globals';

import type { IBASquadCombatState } from '@/types/gameplay';

import {
  getNumberActiveTroopers,
  isDmgLight,
  isDmgModerate,
} from '../baCombat';

// =============================================================================
// Fixtures
// =============================================================================

/**
 * Build a fresh 4-trooper squad with `armorPerTrooper` armor each.
 * Indices are 1-based per MegaMek convention.
 */
function makeSquad(squadSize = 4, armorPerTrooper = 5): IBASquadCombatState {
  return {
    troopers: Array.from({ length: squadSize }, (_, i) => ({
      index: i + 1,
      alive: true,
      armorRemaining: armorPerTrooper,
      equipmentDestroyed: [],
    })),
    swarmingUnitId: undefined,
    swarmedByUnitIds: [],
    mountedOn: undefined,
    mimeticActiveThisTurn: false,
    stealthActiveThisTurn: false,
  };
}

// =============================================================================
// §1 — Dead-trooper retention
// =============================================================================

describe('dead-trooper retention', () => {
  it('getNumberActiveTroopers returns 3 when one trooper is dead', () => {
    const state = makeSquad(4, 5);
    state.troopers[1].alive = false;
    state.troopers[1].armorRemaining = 0;

    expect(getNumberActiveTroopers(state)).toBe(3);
  });
});

// =============================================================================
// §1 — Helper thresholds
// =============================================================================

describe('isDmgLight / isDmgModerate', () => {
  it('full squad — neither light nor moderate', () => {
    const state = makeSquad(4, 5);
    expect(isDmgLight(state)).toBe(false);
    expect(isDmgModerate(state)).toBe(false);
  });

  it('3 of 4 alive (75%) — light damage, NOT moderate', () => {
    const state = makeSquad(4, 5);
    state.troopers[0].alive = false;
    state.troopers[0].armorRemaining = 0;
    // 3/4 = 0.75 — not < 0.9? Yes it is → light=true; not < 0.75 → moderate=false
    expect(isDmgLight(state)).toBe(true);
    expect(isDmgModerate(state)).toBe(false);
  });

  it('2 of 4 alive (50%) — both light and moderate', () => {
    const state = makeSquad(4, 5);
    state.troopers[0].alive = false;
    state.troopers[0].armorRemaining = 0;
    state.troopers[1].alive = false;
    state.troopers[1].armorRemaining = 0;
    expect(isDmgLight(state)).toBe(true);
    expect(isDmgModerate(state)).toBe(true);
  });

  it('empty squad returns false for both helpers', () => {
    const state = makeSquad(0, 5);
    expect(isDmgLight(state)).toBe(false);
    expect(isDmgModerate(state)).toBe(false);
  });
});
