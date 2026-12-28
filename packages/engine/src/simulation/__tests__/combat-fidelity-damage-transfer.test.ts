/**
 * The two locations whose damage does not transfer: head and center torso.
 * The transfer table is tested in
 * `types/gameplay/__tests__/CombatLocationHelpers.test.ts`.
 */

import type { CombatLocationValues } from '@/types/gameplay';
import type {
  IUnitDamageState,
  RearArmorLocation,
} from '@/utils/gameplay/damage/types';

import { applyDamageWithTransfer } from '@/utils/gameplay/damage';

// ---------------------------------------------------------------------------
// Fixture builder
// ---------------------------------------------------------------------------

/**
 * Build a damage state where every location has 1 armor + 1 structure
 * and rear-torso armor is non-zero. With 5 damage, the source location
 * dies (1 armor absorbed, 1 structure absorbed, 3 overflow) and the
 * next location in the transfer chain absorbs the residual.
 */
function makeBaselineState(): IUnitDamageState {
  const armor: CombatLocationValues = {
    head: 1,
    center_torso: 1,
    center_torso_rear: 0,
    left_torso: 1,
    left_torso_rear: 0,
    right_torso: 1,
    right_torso_rear: 0,
    left_arm: 1,
    right_arm: 1,
    left_leg: 1,
    right_leg: 1,
  };
  const rearArmor: Record<RearArmorLocation, number> = {
    center_torso: 1,
    left_torso: 1,
    right_torso: 1,
  };
  const structure: CombatLocationValues = {
    head: 1,
    center_torso: 1,
    center_torso_rear: 0, // unused; structure is keyed off front
    left_torso: 1,
    left_torso_rear: 0,
    right_torso: 1,
    right_torso_rear: 0,
    left_arm: 1,
    right_arm: 1,
    left_leg: 1,
    right_leg: 1,
  };
  return {
    armor,
    rearArmor,
    structure,
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('combat-fidelity / Damage transfer chain (locations that do not transfer)', () => {
  it('HD: head does not transfer (overflow discarded)', () => {
    const state = makeBaselineState();
    const { state: after, results } = applyDamageWithTransfer(state, 'head', 5);
    // Single result — head dies, residual cannot flow.
    expect(results).toHaveLength(1);
    expect(results[0].location).toBe('head');
    expect(results[0].destroyed).toBe(true);
    expect(results[0].armorDamage).toBe(1);
    expect(results[0].structureDamage).toBe(1);
    expect(results[0].transferredDamage).toBe(0);
    expect(results[0].transferLocation).toBeUndefined();
    expect(after.destroyedLocations).toContain('head');
  });

  it('CT: center torso does not transfer (terminal)', () => {
    const state = makeBaselineState();
    const { state: after, results } = applyDamageWithTransfer(
      state,
      'center_torso',
      5,
    );
    expect(results).toHaveLength(1);
    expect(results[0].location).toBe('center_torso');
    expect(results[0].destroyed).toBe(true);
    expect(results[0].transferredDamage).toBe(0);
    expect(results[0].transferLocation).toBeUndefined();
    expect(after.destroyedLocations).toContain('center_torso');
  });
});
