import { resolveDamage } from '../damage';
import * as hitLocation from '../hitLocation';
import { createTestState } from './damage.test-helpers';

// =============================================================================
// Mock Setup
// =============================================================================

const mockRoll2d6 = hitLocation.roll2d6 as jest.MockedFunction<
  typeof hitLocation.roll2d6
>;
const createMockRoll = hitLocation.createDiceRoll;

describe('resolveDamage', () => {
  describe('basic damage resolution', () => {
    it('should resolve armor damage correctly', () => {
      const state = createTestState();
      const { state: newState, result } = resolveDamage(
        state,
        'center_torso',
        5,
      );

      expect(result.locationDamages.length).toBe(1);
      expect(result.locationDamages[0].armorDamage).toBe(5);
      expect(result.unitDestroyed).toBe(false);
      expect(newState.armor['center_torso']).toBe(15);
    });

    it('should return empty location damages for zero damage', () => {
      const state = createTestState();
      const { state: newState, result } = resolveDamage(state, 'left_arm', 0);

      // Zero damage produces no location damage results
      expect(result.locationDamages.length).toBe(0);
      expect(result.unitDestroyed).toBe(false);
      // State should be unchanged except for possible destruction check
      expect(newState.armor['left_arm']).toBe(state.armor['left_arm']);
    });
  });

  describe('head hit pilot damage', () => {
    it('should apply pilot damage on head hit', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6)); // passes consciousness
      const state = createTestState();
      const { state: newState, result } = resolveDamage(state, 'head', 3);

      expect(result.pilotDamage).toBeDefined();
      expect(result.pilotDamage?.source).toBe('head_hit');
      expect(result.pilotDamage?.woundsInflicted).toBe(1);
      expect(newState.pilotWounds).toBe(1);
    });

    it('should not apply pilot damage for zero damage to head', () => {
      const state = createTestState();
      const { result } = resolveDamage(state, 'head', 0);

      expect(result.pilotDamage).toBeUndefined();
    });

    it('should not apply pilot damage for non-head locations', () => {
      const state = createTestState();
      const { result } = resolveDamage(state, 'center_torso', 10);

      expect(result.pilotDamage).toBeUndefined();
    });
  });

  describe('unit destruction', () => {
    it('should detect head destruction', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, head: 0 },
        structure: { ...createTestState().structure, head: 2 },
      });
      mockRoll2d6.mockReturnValue(createMockRoll(1, 1)); // fails consciousness but doesn't matter
      const { state: newState, result } = resolveDamage(state, 'head', 10);

      expect(result.unitDestroyed).toBe(true);
      expect(result.destructionCause).toBe('head_destroyed');
      expect(newState.destroyed).toBe(true);
    });

    it('should detect center torso destruction', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, center_torso: 0 },
        structure: { ...createTestState().structure, center_torso: 5 },
      });
      const { result } = resolveDamage(state, 'center_torso', 20);

      expect(result.unitDestroyed).toBe(true);
      expect(result.destructionCause).toBe('ct_destroyed');
    });

    it('should detect pilot death from head hit', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState({ pilotWounds: 5 });
      const { state: newState, result } = resolveDamage(state, 'head', 1);

      expect(result.unitDestroyed).toBe(true);
      expect(result.destructionCause).toBe('pilot_death');
      expect(result.pilotDamage?.dead).toBe(true);
      expect(newState.destroyed).toBe(true);
    });
  });

  describe('damage transfer', () => {
    it('should handle damage transfer to center torso', () => {
      const state = createTestState({
        armor: {
          ...createTestState().armor,
          left_arm: 0,
          left_torso: 0,
        },
        structure: {
          ...createTestState().structure,
          left_arm: 1,
          left_torso: 1,
        },
      });

      const { result } = resolveDamage(state, 'left_arm', 10);

      expect(result.locationDamages.length).toBe(3);
      expect(result.locationDamages[2].location).toBe('center_torso');
    });
  });

  describe('critical hit handling', () => {
    it('should return empty critical hits array', () => {
      const state = createTestState({
        armor: { ...createTestState().armor, left_arm: 0 },
      });

      const { result } = resolveDamage(state, 'left_arm', 5);

      // Note: Critical hit resolution is flagged but not fully resolved here
      expect(result.criticalHits).toEqual([]);
    });
  });

  describe('immutability', () => {
    it('should not mutate original state', () => {
      const state = createTestState();
      const originalArmor = state.armor['center_torso'];

      resolveDamage(state, 'center_torso', 10);

      expect(state.armor['center_torso']).toBe(originalArmor);
    });
  });
});
