import { applyDamageToLocation } from '../damage';
import { createTestState } from './damage.test-helpers';

describe('applyDamageToLocation', () => {
  describe('damage to armor only', () => {
    it('should reduce armor without affecting structure', () => {
      const state = createTestState();
      const { state: newState, result } = applyDamageToLocation(
        state,
        'center_torso',
        5,
      );

      expect(result.armorDamage).toBe(5);
      expect(result.structureDamage).toBe(0);
      expect(result.armorRemaining).toBe(15); // 20 - 5
      expect(result.structureRemaining).toBe(16);
      expect(result.destroyed).toBe(false);
      expect(newState.armor['center_torso']).toBe(15);
    });

    it('should handle damage equal to armor', () => {
      const state = createTestState();
      const { result } = applyDamageToLocation(state, 'left_arm', 10);

      expect(result.armorDamage).toBe(10);
      expect(result.structureDamage).toBe(0);
      expect(result.armorRemaining).toBe(0);
      expect(result.destroyed).toBe(false);
    });

    it('should handle zero damage', () => {
      const state = createTestState();
      const { state: newState, result } = applyDamageToLocation(
        state,
        'center_torso',
        0,
      );

      expect(result.armorDamage).toBe(0);
      expect(result.structureDamage).toBe(0);
      expect(result.armorRemaining).toBe(20);
      expect(result.structureRemaining).toBe(16);
      expect(result.destroyed).toBe(false);
      expect(newState.armor['center_torso']).toBe(20);
    });

    it('should handle damage to location with zero armor', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
      });
      const { result } = applyDamageToLocation(state, 'left_arm', 5);

      expect(result.armorDamage).toBe(0);
      expect(result.structureDamage).toBe(5);
      expect(result.armorRemaining).toBe(0);
      expect(result.structureRemaining).toBe(3); // 8 - 5
    });

    it('should handle small damage to head', () => {
      const state = createTestState();
      const { result } = applyDamageToLocation(state, 'head', 3);

      expect(result.armorDamage).toBe(3);
      expect(result.structureDamage).toBe(0);
      expect(result.armorRemaining).toBe(6); // 9 - 3
      expect(result.destroyed).toBe(false);
    });
  });

  describe('damage through armor to structure', () => {
    it('should apply excess damage to structure', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 5 },
      });
      const { state: newState, result } = applyDamageToLocation(
        state,
        'left_arm',
        10,
      );

      expect(result.armorDamage).toBe(5);
      expect(result.structureDamage).toBe(5);
      expect(result.armorRemaining).toBe(0);
      expect(result.structureRemaining).toBe(3); // 8 - 5
      expect(result.destroyed).toBe(false);
      expect(newState.structure['left_arm']).toBe(3);
    });

    it('should correctly calculate damage split between armor and structure', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, right_leg: 7 },
        structure: { ...createTestState().structure, right_leg: 10 },
      });
      const { result } = applyDamageToLocation(state, 'right_leg', 12);

      expect(result.armorDamage).toBe(7);
      expect(result.structureDamage).toBe(5);
      expect(result.armorRemaining).toBe(0);
      expect(result.structureRemaining).toBe(5);
    });
  });

  describe('location destruction', () => {
    it('should destroy location when structure is depleted', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
        structure: { ...createTestState().structure, left_arm: 5 },
      });
      const { state: newState, result } = applyDamageToLocation(
        state,
        'left_arm',
        10,
      );

      expect(result.structureDamage).toBe(5);
      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(5); // 10 - 5 structure
      expect(result.transferLocation).toBe('left_torso');
      expect(newState.destroyedLocations).toContain('left_arm');
    });

    it.each([
      ['right arm to right torso', 'right_arm', 3, 10, 7, 'right_torso'],
      ['left leg to left torso', 'left_leg', 2, 8, 6, 'left_torso'],
      ['right leg to right torso', 'right_leg', 4, 10, 6, 'right_torso'],
      ['side torsos to center torso', 'left_torso', 5, 15, 10, 'center_torso'],
    ] as const)(
      'should transfer damage from %s',
      (_name, location, structure, damage, transferred, target) => {
        const state = createTestState({
          armor: { ...createTestState().armor, [location]: 0 },
          structure: {
            ...createTestState().structure,
            [location]: structure,
          },
        });
        const { result } = applyDamageToLocation(state, location, damage);

        expect(result.destroyed).toBe(true);
        expect(result.transferredDamage).toBe(transferred);
        expect(result.transferLocation).toBe(target);
      },
    );

    it('should not transfer damage from destroyed head', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, head: 0 },
        structure: { ...createTestState().structure, head: 2 },
      });
      const { result } = applyDamageToLocation(state, 'head', 10);

      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(0);
      expect(result.transferLocation).toBeUndefined();
    });

    it('should not transfer damage from destroyed center torso', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, center_torso: 0 },
        structure: { ...createTestState().structure, center_torso: 5 },
      });
      const { result } = applyDamageToLocation(state, 'center_torso', 20);

      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(0);
      expect(result.transferLocation).toBeUndefined();
    });

    it('should destroy location exactly when structure reaches zero', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
        structure: { ...createTestState().structure, left_arm: 5 },
      });
      const { result } = applyDamageToLocation(state, 'left_arm', 5);

      expect(result.structureDamage).toBe(5);
      expect(result.structureRemaining).toBe(0);
      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(0);
    });
  });

  describe('already destroyed locations', () => {
    it('should transfer all damage from destroyed location', () => {
      const state = createTestState({
        destroyedLocations: ['left_arm'],
      });
      const { result } = applyDamageToLocation(state, 'left_arm', 10);

      expect(result.armorDamage).toBe(0);
      expect(result.structureDamage).toBe(0);
      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(10);
      expect(result.transferLocation).toBe('left_torso');
    });

    it('should not transfer damage from destroyed head', () => {
      const state = createTestState({
        destroyedLocations: ['head'],
      });
      const { result } = applyDamageToLocation(state, 'head', 10);

      expect(result.armorDamage).toBe(0);
      expect(result.structureDamage).toBe(0);
      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(0);
    });

    it('should not transfer damage from destroyed center torso', () => {
      const state = createTestState({
        destroyedLocations: ['center_torso'],
      });
      const { result } = applyDamageToLocation(state, 'center_torso', 10);

      expect(result.armorDamage).toBe(0);
      expect(result.structureDamage).toBe(0);
      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(0);
    });

    it('should transfer damage from destroyed leg to torso', () => {
      const state = createTestState({
        destroyedLocations: ['right_leg'],
      });
      const { result } = applyDamageToLocation(state, 'right_leg', 15);

      expect(result.transferredDamage).toBe(15);
      expect(result.transferLocation).toBe('right_torso');
    });
  });

  describe('rear armor', () => {
    it('should apply damage to rear armor for rear locations', () => {
      const state = createTestState();
      const { state: newState, result } = applyDamageToLocation(
        state,
        'center_torso_rear',
        5,
      );

      expect(result.armorDamage).toBe(5);
      expect(result.armorRemaining).toBe(3); // 8 - 5
      expect(newState.rearArmor['center_torso']).toBe(3);
    });

    it('should damage structure when rear armor is depleted', () => {
      const state = createTestState({
        rearArmor: { ...createTestState().rearArmor, left_torso: 3 },
      });
      const { result } = applyDamageToLocation(state, 'left_torso_rear', 8);

      expect(result.armorDamage).toBe(3);
      expect(result.structureDamage).toBe(5);
      expect(result.structureRemaining).toBe(7); // 12 - 5
    });

    it('destroys the side torso and transfers rear damage to the center rear', () => {
      const state = createTestState({
        rearArmor: { ...createTestState().rearArmor, right_torso: 0 },
        structure: { ...createTestState().structure, right_torso: 5 },
      });
      const { state: newState, result } = applyDamageToLocation(
        state,
        'right_torso_rear',
        10,
      );

      expect(result.destroyed).toBe(true);
      expect(result.transferredDamage).toBe(5);
      expect(result.transferLocation).toBe('center_torso_rear');
      expect(newState.destroyedLocations).toContain('right_torso_rear');
      expect(newState.destroyedLocations).toContain('right_torso');
    });
  });

  describe('immutability', () => {
    it('should not mutate the original state', () => {
      const state = createTestState();
      const originalArmor = state.armor['center_torso'];
      const originalStructure = state.structure['center_torso'];

      applyDamageToLocation(state, 'center_torso', 25);

      expect(state.armor['center_torso']).toBe(originalArmor);
      expect(state.structure['center_torso']).toBe(originalStructure);
    });

    it('should not mutate destroyed locations array', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
        structure: { ...createTestState().structure, left_arm: 3 },
      });
      const originalDestroyedLength = state.destroyedLocations.length;

      applyDamageToLocation(state, 'left_arm', 10);

      expect(state.destroyedLocations.length).toBe(originalDestroyedLength);
    });

    it('should return new state object', () => {
      const state = createTestState();
      const { state: newState } = applyDamageToLocation(
        state,
        'center_torso',
        5,
      );

      expect(newState).not.toBe(state);
      expect(newState.armor).not.toBe(state.armor);
    });
  });
});
