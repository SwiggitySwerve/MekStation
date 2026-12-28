/**
 * Head destruction: hits against a head with stripped armor, resolved with
 * `resolveDamage`, deplete the structure and destroy the unit.
 */

import type { CombatLocation } from '@/types/gameplay';
import type { IUnitDamageState } from '@/utils/gameplay/damage';

import { resolveDamage } from '@/utils/gameplay/damage';

// =============================================================================
// Fixture builders
// =============================================================================

/**
 * Build a primed `IUnitDamageState` with head armor stripped and full
 * structure on every other location. Each head hit will reach structure
 * directly and trigger pilot damage.
 */
function buildPrimedHeadStripped(): IUnitDamageState {
  const armor = {
    head: 0,
    center_torso: 47,
    center_torso_rear: 14,
    left_torso: 32,
    left_torso_rear: 10,
    right_torso: 32,
    right_torso_rear: 10,
    left_arm: 34,
    right_arm: 34,
    left_leg: 41,
    right_leg: 41,
  } as const;
  const structure = {
    head: 3,
    center_torso: 31,
    center_torso_rear: 0,
    left_torso: 21,
    left_torso_rear: 0,
    right_torso: 21,
    right_torso_rear: 0,
    left_arm: 17,
    right_arm: 17,
    left_leg: 21,
    right_leg: 21,
  } as const;
  return {
    armor,
    rearArmor: { center_torso: 14, left_torso: 10, right_torso: 10 },
    structure,
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}

// =============================================================================
// Scenario: 3 sequential head hits → head_destroyed + 3 pilot wounds
// =============================================================================

describe('Scenario: head 3-shot KIA (P6b — task 6.8)', () => {
  it('three 1-damage head hits → 3 pilot wounds, head structure depleted, unit destroyed', () => {
    let state = buildPrimedHeadStripped();
    const totalWoundsSeq: number[] = [];

    for (let i = 0; i < 3; i++) {
      const result = resolveDamage(state, 'head' as CombatLocation, 1);
      state = result.state;
      const pilotDamage = result.result.pilotDamage;
      // Each head hit MUST produce a pilotDamage record with woundsInflicted=1.
      expect(pilotDamage).toBeDefined();
      expect(pilotDamage!.woundsInflicted).toBe(1);
      expect(pilotDamage!.source).toBe('head_hit');
      totalWoundsSeq.push(pilotDamage!.totalWounds);
    }

    // After 3 head hits: pilot has 3 wounds (one per hit).
    expect(state.pilotWounds).toBe(3);
    expect(totalWoundsSeq).toEqual([1, 2, 3]);

    // After 3 head hits at 1 damage each: head structure was 3 → 0.
    expect(state.structure.head).toBe(0);

    expect(state.destroyed).toBe(true);
    expect(state.destructionCause).toBe('head_destroyed');
  });

  it('large head hits apply one pilot wound and can destroy the head', () => {
    // A single 20-damage head hit applies full damage to the head. Pilot
    // damage remains one wound because the wound count is per head hit, not
    // proportional to damage.
    const state0 = buildPrimedHeadStripped();
    const result = resolveDamage(state0, 'head' as CombatLocation, 20);

    // Pilot got exactly 1 wound from this single hit.
    expect(result.state.pilotWounds).toBe(1);
    // Head structure zeroed by the fatal head hit.
    expect(result.state.structure.head).toBe(0);
    // Unit destroyed by fatal head structure loss.
    expect(result.state.destroyed).toBe(true);
    expect(result.state.destructionCause).toBe('head_destroyed');
  });
});
