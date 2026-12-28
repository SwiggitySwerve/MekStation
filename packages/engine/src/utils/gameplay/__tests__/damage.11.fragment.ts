import type { CombatLocationValues } from '@/types/gameplay';

import { applyDamageWithTransfer, resolveDamage } from '../damage';
import * as hitLocation from '../hitLocation';
import { createTestState } from './damage.test-helpers';

// =============================================================================
// Mock Setup
// =============================================================================

const mockRoll2d6 = hitLocation.roll2d6 as jest.MockedFunction<
  typeof hitLocation.roll2d6
>;
const createMockRoll = hitLocation.createDiceRoll;

// =============================================================================
// Test Fixtures
// =============================================================================

/**
 * Create minimal armor values for testing.
 */
function createZeroArmor(): CombatLocationValues {
  return {
    head: 0,
    center_torso: 0,
    left_torso: 0,
    right_torso: 0,
    left_arm: 0,
    right_arm: 0,
    left_leg: 0,
    right_leg: 0,
    center_torso_rear: 0,
    left_torso_rear: 0,
    right_torso_rear: 0,
  };
}

/**
 * Create minimal structure values for testing.
 */
function createMinimalStructure(): CombatLocationValues {
  return {
    head: 1,
    center_torso: 1,
    left_torso: 1,
    right_torso: 1,
    left_arm: 1,
    right_arm: 1,
    left_leg: 1,
    right_leg: 1,
    center_torso_rear: 1,
    left_torso_rear: 1,
    right_torso_rear: 1,
  };
}

describe('Integration: Full damage scenarios', () => {
  it('should correctly process damage chain destroying multiple locations', () => {
    const state = createTestState({
      armor: {
        ...createZeroArmor(),
      },
      structure: {
        ...createMinimalStructure(),
      },
    });

    const { state: newState, results } = applyDamageWithTransfer(
      state,
      'left_arm',
      10,
    );

    // Should destroy arm (1 structure) -> torso (1 structure) -> CT gets remaining
    expect(newState.destroyedLocations).toContain('left_arm');
    expect(newState.destroyedLocations).toContain('left_torso');
    expect(results.length).toBe(3);
  });

  it('should handle combat with pilot taking damage and passing consciousness', () => {
    mockRoll2d6.mockReturnValue(createMockRoll(6, 6)); // passes all checks
    const state = createTestState();

    const { state: finalState, result } = resolveDamage(state, 'head', 5);

    expect(result.pilotDamage?.woundsInflicted).toBe(1);
    expect(result.pilotDamage?.conscious).toBe(true);
    expect(finalState.pilotConscious).toBe(true);
    expect(finalState.destroyed).toBe(false);
  });

  it('should handle center torso destruction from transfer chain', () => {
    const state = createTestState({
      armor: {
        ...createZeroArmor(),
      },
      structure: {
        ...createTestState().structure,
        left_arm: 1,
        left_torso: 1,
        center_torso: 1,
      },
    });

    const { state: finalState, result } = resolveDamage(state, 'left_arm', 10);

    expect(result.unitDestroyed).toBe(true);
    expect(result.destructionCause).toBe('ct_destroyed');
    expect(finalState.destroyed).toBe(true);
    expect(finalState.destroyedLocations).toContain('center_torso');
  });

  it('should handle rear armor damage correctly', () => {
    const state = createTestState();

    const { state: newState, result } = resolveDamage(
      state,
      'center_torso_rear',
      10,
    );

    expect(result.locationDamages[0].armorDamage).toBe(8); // All rear armor
    expect(result.locationDamages[0].structureDamage).toBe(2); // 2 structure damage
    expect(newState.rearArmor.center_torso).toBe(0);
    expect(newState.structure.center_torso).toBe(14);
  });
});
