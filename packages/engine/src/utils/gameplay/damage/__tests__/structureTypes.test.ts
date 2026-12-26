/**
 * Composite structure loses twice the damage that reaches it, reinforced
 * structure half, rounded up. What a lost location passes on is counted back,
 * and the piloting roll for 20 damage counts the damage before the change
 * (MegaMek 48fcb2f64 TWDamageManager.java:975-1100).
 */
import type { CombatLocationValues } from '@/types/gameplay';

import type { AlteredStructure } from '../structureTypes';
import type { IUnitDamageState } from '../types';

import {
  applyDamageWithTransfer,
  applyInternalDamageWithTransfer,
  phaseDamageOf,
} from '../index';

/** Armor 2 and structure 10 in a left arm of the given type, 10 and 20 behind. */
function unit(
  type: AlteredStructure | undefined,
  structure = 10,
): IUnitDamageState {
  return {
    armor: { left_arm: 2, left_torso: 10 } as CombatLocationValues,
    rearArmor: { center_torso: 0, left_torso: 0, right_torso: 0 },
    structure: { left_arm: structure, left_torso: 20 } as CombatLocationValues,
    destroyedLocations: [],
    ...(type && { structureTypeByLocation: { left_arm: type } }),
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}

describe('damage of 2 armor and then the structure', () => {
  it.each([
    // type, structure, damage, structure left, passed on, phase total here
    [undefined, 10, 6, 6, 0, 6],
    ['composite', 10, 6, 2, 0, 6],
    ['composite', 10, 7, 0, 0, 12],
    ['composite', 10, 12, 0, 5, 12],
    ['composite', 9, 7, 0, 0, 11],
    ['composite', 9, 8, 0, 1, 11],
    ['reinforced', 10, 7, 7, 0, 7],
    ['reinforced', 10, 8, 7, 0, 8],
    ['reinforced', 10, 20, 1, 0, 20],
    ['reinforced', 10, 21, 0, 0, 12],
    ['reinforced', 10, 22, 0, 0, 12],
    ['reinforced', 10, 25, 0, 3, 12],
  ] as const)(
    '%s structure of %i, %i damage: %i left, %i passed on, %i for the phase',
    (type, structure, damage, left, passedOn, phase) => {
      const { state, results } = applyDamageWithTransfer(
        unit(type, structure),
        'left_arm',
        damage,
      );
      expect(state.structure.left_arm).toBe(left);
      expect(results[0]).toMatchObject({
        damage,
        structureRemaining: left,
        destroyed: left === 0,
        transferredDamage: passedOn,
      });
      expect(state.armor.left_torso).toBe(10 - passedOn);
      expect(phaseDamageOf(results.slice(0, 1), damage)).toBe(phase);
    },
  );
});

it('damage past the armor goes by the same rule', () => {
  const { state, results } = applyInternalDamageWithTransfer(
    unit('composite'),
    'left_arm',
    8,
  );
  expect(state.structure.left_arm).toBe(0);
  expect(state.structure.left_torso).toBe(17);
  expect(results.map(({ transferredDamage }) => transferredDamage)).toEqual([
    3, 0,
  ]);
});

it('a hit in the back finds the structure of the torso', () => {
  const torso: IUnitDamageState = {
    ...unit(undefined),
    structureTypeByLocation: { left_torso: 'reinforced' },
  };
  const { state } = applyDamageWithTransfer(torso, 'left_torso_rear', 6);
  expect(state.structure.left_torso).toBe(17);
});
