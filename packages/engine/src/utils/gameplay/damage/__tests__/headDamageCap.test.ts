/**
 * Head damage parity tests for `resolveDamage`.
 *
 * MegaMek routes normal-cockpit BattleMech head hits through the same armor
 * and internal-structure damage path as other locations. The head hit wounds
 * the pilot once, but incoming damage is not capped to 3.
 */

import type { CombatLocation } from '@/types/gameplay';

import { resolveDamage } from '..';
import { createTestState as freshState } from '../../__tests__/damage.test-helpers';

const sixes = () => 6;

describe('resolveDamage head damage parity', () => {
  it('applies full AC/20 damage to head armor/internal structure without a 3-point cap', () => {
    const state = freshState();
    const { state: after, result } = resolveDamage(
      state,
      'head' as CombatLocation,
      20,
      sixes,
    );

    expect(result.locationDamages).toHaveLength(1);
    const [headResult] = result.locationDamages;
    expect(headResult.location).toBe('head');
    expect(headResult.damage).toBe(20);
    expect(headResult.armorDamage).toBe(9);
    expect(headResult.structureDamage).toBe(3);
    expect(headResult.armorRemaining).toBe(0);
    expect(headResult.structureRemaining).toBe(0);
    expect(headResult.destroyed).toBe(true);
    expect(headResult.transferredDamage).toBe(0);
    expect(headResult.transferLocation).toBeUndefined();

    expect(after.armor.head).toBe(0);
    expect(after.structure.head).toBe(0);
    expect(after.destroyedLocations).toContain('head');
    expect(result.unitDestroyed).toBe(true);
    expect(result.destructionCause).toBe('head_destroyed');
  });

  it('applies cluster-group calls independently without a head-specific cap', () => {
    let state = freshState();
    for (let i = 0; i < 6; i++) {
      const { state: next, result } = resolveDamage(
        state,
        'head' as CombatLocation,
        1,
        sixes,
      );
      expect(result.locationDamages[0].damage).toBe(1);
      state = next;
    }
    expect(state.armor.head).toBe(3);
  });

  it('lets a high-damage cluster group penetrate head structure', () => {
    const state = freshState({ armor: { ...freshState().armor, head: 4 } });
    const { state: after, result } = resolveDamage(
      state,
      'head' as CombatLocation,
      5,
      sixes,
    );
    expect(result.locationDamages[0].damage).toBe(5);
    expect(result.locationDamages[0].armorDamage).toBe(4);
    expect(result.locationDamages[0].structureDamage).toBe(1);
    expect(after.armor.head).toBe(0);
    expect(after.structure.head).toBe(2);
  });

  it.each([
    {
      name: 'still applies pilot damage once when armor is penetrated',
      pilotAbilities: undefined,
      inflicted: 1,
    },
    {
      name: 'suppresses head-hit pilot damage for Dermal Armor, not damage',
      pilotAbilities: ['dermal_armor'],
      inflicted: undefined,
    },
  ])('$name', ({ pilotAbilities, inflicted }) => {
    const state = freshState({
      armor: { ...freshState().armor, head: 2 },
      pilotAbilities,
    });

    const { state: after, result } = resolveDamage(
      state,
      'head' as CombatLocation,
      20,
      sixes,
    );

    expect(result.locationDamages[0]).toMatchObject({
      location: 'head',
      damage: 20,
      armorDamage: 2,
      structureDamage: 3,
    });
    expect(after.structure.head).toBe(0);
    expect(result.pilotDamage === undefined).toBe(inflicted === undefined);
    expect(result.pilotDamage?.woundsInflicted).toBe(inflicted);
    expect(after.pilotWounds).toBe(inflicted ?? 0);
  });
});
