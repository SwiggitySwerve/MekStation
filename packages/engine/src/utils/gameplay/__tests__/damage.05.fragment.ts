import { applyPilotDamage } from '../damage';
import * as hitLocation from '../hitLocation';
import { createTestState } from './damage.test-helpers';

// =============================================================================
// Mock Setup
// =============================================================================

const mockRoll2d6 = hitLocation.roll2d6 as jest.MockedFunction<
  typeof hitLocation.roll2d6
>;
const createMockRoll = hitLocation.createDiceRoll;

describe('applyPilotDamage', () => {
  describe('wound application', () => {
    it('should add wounds to pilot', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6)); // passes consciousness
      const state = createTestState();
      const { state: newState, result } = applyPilotDamage(
        state,
        2,
        'head_hit',
      );

      expect(result.woundsInflicted).toBe(2);
      expect(result.totalWounds).toBe(2);
      expect(newState.pilotWounds).toBe(2);
    });

    it('should accumulate wounds', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6)); // passes consciousness
      const state = createTestState({ pilotWounds: 3 });
      const { result } = applyPilotDamage(state, 2, 'fall');

      expect(result.woundsInflicted).toBe(2);
      expect(result.totalWounds).toBe(5);
    });

    it('should track damage source', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState();

      for (const source of [
        'head_hit',
        'ammo_explosion',
        'fall',
        'heat',
        'physical_attack',
        'mech_destruction',
      ] as const) {
        expect(applyPilotDamage(state, 1, source).result.source).toBe(source);
      }
    });
  });

  describe('consciousness checks', () => {
    it('should require consciousness check when wounded', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState();
      const { result } = applyPilotDamage(state, 1, 'head_hit');

      expect(result.consciousnessCheckRequired).toBe(true);
    });

    it('should not require consciousness check for zero wounds', () => {
      const state = createTestState();
      const { result } = applyPilotDamage(state, 0, 'head_hit');

      expect(result.consciousnessCheckRequired).toBe(false);
      expect(result.consciousnessRoll).toBeUndefined();
    });

    it.each([
      [
        'should pass consciousness check when roll beats target',
        0,
        6,
        6,
        12,
        3,
        true,
      ],
      [
        'should fail consciousness check when roll does not beat target',
        2,
        3,
        2,
        5,
        7,
        false,
      ],
      [
        'should pass consciousness check when roll equals target (need to meet)',
        1,
        2,
        3,
        5,
        5,
        true,
      ],
    ] as const)('%s', (_name, wounds, die1, die2, total, target, conscious) => {
      mockRoll2d6.mockReturnValue(createMockRoll(die1, die2));
      const state = createTestState({ pilotWounds: wounds });
      const { state: newState, result } = applyPilotDamage(
        state,
        1,
        'head_hit',
      );

      expect(result.consciousnessTarget).toBe(target);
      expect(result.consciousnessRoll?.total).toBe(total);
      expect(result.conscious).toBe(conscious);
      expect(newState.pilotConscious).toBe(conscious);
    });

    it('should calculate correct target for 5 wounds', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState({ pilotWounds: 4 });
      const { result } = applyPilotDamage(state, 1, 'head_hit');

      expect(result.consciousnessTarget).toBe(11);
    });
  });

  describe('pilot death', () => {
    it('should kill pilot at 6 wounds', () => {
      const state = createTestState({ pilotWounds: 5 });
      const { state: newState, result } = applyPilotDamage(
        state,
        1,
        'head_hit',
      );

      expect(result.dead).toBe(true);
      expect(result.totalWounds).toBe(6);
      expect(newState.pilotWounds).toBe(6);
      expect(newState.pilotConscious).toBe(false);
      expect(newState.destroyed).toBe(true);
      expect(newState.destructionCause).toBe('pilot_death');
    });

    it('should kill pilot when wounds exceed 6', () => {
      const state = createTestState({ pilotWounds: 3 });
      const { state: newState, result } = applyPilotDamage(
        state,
        5,
        'ammo_explosion',
      );

      expect(result.dead).toBe(true);
      expect(result.totalWounds).toBe(8);
      expect(newState.destroyed).toBe(true);
    });

    it('should not require consciousness check when killing pilot', () => {
      const state = createTestState({ pilotWounds: 5 });
      const { result } = applyPilotDamage(state, 1, 'head_hit');

      expect(result.dead).toBe(true);
      expect(result.consciousnessCheckRequired).toBe(false);
    });

    it('should not die at 5 wounds', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState({ pilotWounds: 4 });
      const { result } = applyPilotDamage(state, 1, 'head_hit');

      expect(result.dead).toBe(false);
      expect(result.totalWounds).toBe(5);
    });
  });

  describe('immutability', () => {
    it('should not mutate original state', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState({ pilotWounds: 2 });
      const originalWounds = state.pilotWounds;

      applyPilotDamage(state, 3, 'head_hit');

      expect(state.pilotWounds).toBe(originalWounds);
    });

    it('should return new state object', () => {
      mockRoll2d6.mockReturnValue(createMockRoll(6, 6));
      const state = createTestState();
      const { state: newState } = applyPilotDamage(state, 1, 'head_hit');

      expect(newState).not.toBe(state);
    });
  });
});
