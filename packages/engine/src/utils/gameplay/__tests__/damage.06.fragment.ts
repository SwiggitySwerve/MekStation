import { checkUnitDestruction } from '../damage';
import { createTestState } from './damage.test-helpers';

describe('checkUnitDestruction', () => {
  describe('already destroyed', () => {
    it('should return destroyed true if already destroyed', () => {
      const state = createTestState({
        destroyed: true,
        destructionCause: 'damage',
      });
      const result = checkUnitDestruction(state);

      expect(result.destroyed).toBe(true);
      expect(result.cause).toBe('damage');
      expect(result.state).toBe(state);
    });

    it('should preserve existing destruction cause', () => {
      const state = createTestState({
        destroyed: true,
        destructionCause: 'ammo_explosion',
      });
      const result = checkUnitDestruction(state);

      expect(result.cause).toBe('ammo_explosion');
    });

    it('should default cause to damage if not specified', () => {
      const state = createTestState({
        destroyed: true,
        destructionCause: undefined,
      });
      const result = checkUnitDestruction(state);

      expect(result.cause).toBe('damage');
    });
  });

  describe('head destruction', () => {
    it('should destroy unit when head is destroyed', () => {
      const state = createTestState({
        destroyedLocations: ['head'],
      });
      const { state: newState, destroyed, cause } = checkUnitDestruction(state);

      expect(destroyed).toBe(true);
      expect(cause).toBe('head_destroyed');
      expect(newState.destroyed).toBe(true);
      expect(newState.destructionCause).toBe('head_destroyed');
    });

    it('should not destroy unit if head is not in destroyed list', () => {
      const state = createTestState({
        destroyedLocations: ['left_arm', 'right_arm'],
      });
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });
  });

  describe('center torso destruction', () => {
    it('should destroy unit when center torso is destroyed', () => {
      const state = createTestState({
        destroyedLocations: ['center_torso'],
      });
      const { state: newState, destroyed, cause } = checkUnitDestruction(state);

      expect(destroyed).toBe(true);
      expect(cause).toBe('ct_destroyed');
      expect(newState.destroyed).toBe(true);
      expect(newState.destructionCause).toBe('ct_destroyed');
    });

    it('should not destroy unit if only side torsos are destroyed', () => {
      const state = createTestState({
        destroyedLocations: ['left_torso', 'right_torso'],
      });
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });
  });

  describe('cause priority', () => {
    it('should prefer pilot death over fatal location destruction', () => {
      const state = createTestState({
        destroyedLocations: ['head', 'center_torso'],
        pilotWounds: 6,
      });
      const { state: newState, destroyed, cause } = checkUnitDestruction(state);

      expect(destroyed).toBe(true);
      expect(cause).toBe('pilot_death');
      expect(newState.destructionCause).toBe('pilot_death');
    });
  });

  describe('pilot death', () => {
    it('should destroy unit when pilot has 6 wounds', () => {
      const state = createTestState({
        pilotWounds: 6,
      });
      const { state: newState, destroyed, cause } = checkUnitDestruction(state);

      expect(destroyed).toBe(true);
      expect(cause).toBe('pilot_death');
      expect(newState.destroyed).toBe(true);
      expect(newState.destructionCause).toBe('pilot_death');
    });

    it('should destroy unit when pilot has more than 6 wounds', () => {
      const state = createTestState({
        pilotWounds: 8,
      });
      const { destroyed, cause } = checkUnitDestruction(state);

      expect(destroyed).toBe(true);
      expect(cause).toBe('pilot_death');
    });

    it('should not destroy unit if pilot has 5 wounds', () => {
      const state = createTestState({
        pilotWounds: 5,
      });
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });
  });

  describe('non-destruction scenarios', () => {
    it('should not destroy unit with limbs destroyed', () => {
      const state = createTestState({
        destroyedLocations: ['left_arm', 'right_arm', 'left_leg', 'right_leg'],
      });
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });

    it('should not destroy unit with side torsos and limbs destroyed', () => {
      const state = createTestState({
        destroyedLocations: [
          'left_torso',
          'right_torso',
          'left_arm',
          'right_arm',
        ],
      });
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });

    it('should not destroy undamaged unit', () => {
      const state = createTestState();
      const { destroyed } = checkUnitDestruction(state);

      expect(destroyed).toBe(false);
    });
  });

  describe('immutability', () => {
    it('should not mutate original state', () => {
      const state = createTestState({
        destroyedLocations: ['head'],
      });
      const originalDestroyed = state.destroyed;

      checkUnitDestruction(state);

      expect(state.destroyed).toBe(originalDestroyed);
    });

    it('should return same state if no destruction', () => {
      const state = createTestState();
      const { state: newState } = checkUnitDestruction(state);

      expect(newState).toBe(state);
    });

    it('should return new state if destruction detected', () => {
      const state = createTestState({
        destroyedLocations: ['center_torso'],
      });
      const { state: newState } = checkUnitDestruction(state);

      expect(newState).not.toBe(state);
    });
  });
});
