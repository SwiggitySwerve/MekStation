import {
  applyDamageToLocation,
  applyDamageWithTransfer,
  resolveDamage,
} from '../damage';
import { createTestState } from './damage.test-helpers';

describe('Side Torso → Arm Destruction Cascade', () => {
  describe('applyDamageToLocation cascade', () => {
    it.each([
      [
        'should destroy left arm when left torso is destroyed',
        'left_torso',
        'left_arm',
      ],
      [
        'should destroy right arm when right torso is destroyed',
        'right_torso',
        'right_arm',
      ],
    ] as const)('%s', (_name, torso, arm) => {
      const state = createTestState({
        armor: { ...createTestState().armor, [torso]: 0 },
        structure: { ...createTestState().structure, [torso]: 3 },
      });

      const { state: newState } = applyDamageToLocation(state, torso, 10);

      expect(newState.destroyedLocations).toContain(torso);
      expect(newState.destroyedLocations).toContain(arm);
      expect(newState.armor[arm]).toBe(0);
      expect(newState.structure[arm]).toBe(0);
    });

    it('should not cascade when arm is already destroyed', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_torso: 0, left_arm: 0 },
        structure: {
          ...createTestState().structure,
          left_torso: 3,
          left_arm: 0,
        },
        destroyedLocations: ['left_arm'],
      });

      const { state: newState } = applyDamageToLocation(
        state,
        'left_torso',
        10,
      );

      expect(newState.destroyedLocations).toContain('left_torso');
      expect(newState.destroyedLocations).toContain('left_arm');
      expect(
        newState.destroyedLocations.filter((l) => l === 'left_arm'),
      ).toHaveLength(1);
    });

    it('should cascade from rear side torso damage', () => {
      const state = createTestState({
        rearArmor: { ...createTestState().rearArmor, right_torso: 0 },
        structure: { ...createTestState().structure, right_torso: 2 },
      });

      const { state: newState } = applyDamageToLocation(
        state,
        'right_torso_rear',
        10,
      );

      expect(newState.destroyedLocations).toContain('right_torso_rear');
      expect(newState.destroyedLocations).toContain('right_torso');
      expect(newState.destroyedLocations).toContain('right_arm');
      expect(newState.armor['right_arm']).toBe(0);
      expect(newState.structure['right_arm']).toBe(0);
    });

    it('should not cascade when non-torso location is destroyed', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
        structure: { ...createTestState().structure, left_arm: 3 },
      });

      const { state: newState } = applyDamageToLocation(state, 'left_arm', 10);

      expect(newState.destroyedLocations).toContain('left_arm');
      expect(newState.destroyedLocations).not.toContain('left_torso');
    });

    it('should not cascade when center torso is destroyed', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, center_torso: 0 },
        structure: { ...createTestState().structure, center_torso: 3 },
      });

      const { state: newState } = applyDamageToLocation(
        state,
        'center_torso',
        10,
      );

      expect(newState.destroyedLocations).toContain('center_torso');
      expect(newState.destroyedLocations).not.toContain('left_arm');
      expect(newState.destroyedLocations).not.toContain('right_arm');
    });
  });

  describe('applyDamageWithTransfer cascade', () => {
    it('should cascade arm destruction during transfer chain through side torso', () => {
      const state = createTestState({
        armor: {
          ...createTestState().armor,
          left_leg: 0,
          left_torso: 0,
        },
        structure: {
          ...createTestState().structure,
          left_leg: 1,
          left_torso: 1,
        },
      });

      const { state: newState } = applyDamageWithTransfer(
        state,
        'left_leg',
        10,
      );

      expect(newState.destroyedLocations).toContain('left_leg');
      expect(newState.destroyedLocations).toContain('left_torso');
      expect(newState.destroyedLocations).toContain('left_arm');
      expect(newState.armor['left_arm']).toBe(0);
      expect(newState.structure['left_arm']).toBe(0);
    });
  });

  describe('resolveDamage cascade', () => {
    it('should cascade arm destruction in full damage resolution', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, right_torso: 0 },
        structure: { ...createTestState().structure, right_torso: 2 },
      });

      const { state: newState, result } = resolveDamage(
        state,
        'right_torso',
        10,
      );

      expect(newState.destroyedLocations).toContain('right_torso');
      expect(newState.destroyedLocations).toContain('right_arm');
      expect(newState.armor['right_arm']).toBe(0);
      expect(newState.structure['right_arm']).toBe(0);
      expect(result.locationDamages[0].destroyed).toBe(true);
    });

    it('should preserve arm armor/structure values when torso not destroyed', () => {
      const state = createTestState();

      const { state: newState } = resolveDamage(state, 'left_torso', 5);

      expect(newState.destroyedLocations).not.toContain('left_arm');
      expect(newState.armor['left_arm']).toBe(10);
      expect(newState.structure['left_arm']).toBe(8);
    });
  });
});
