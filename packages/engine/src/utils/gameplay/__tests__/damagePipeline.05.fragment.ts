/**
 * Damage Pipeline Integration Tests
 *
 * Tests for Phase 3: Wire Damage Pipeline
 * Covers: armor absorption, structure penetration, transfer chain,
 * side torso cascade, head full damage, damageThisPhase tracking
 */

import { resolveDamage, type IUnitDamageState } from '../damage';

function createTestDamageState(
  overrides: Partial<IUnitDamageState> = {},
): IUnitDamageState {
  return {
    armor: {
      head: 9,
      center_torso: 20,
      left_torso: 15,
      right_torso: 15,
      left_arm: 10,
      right_arm: 10,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 0,
      left_torso_rear: 0,
      right_torso_rear: 0,
    },
    rearArmor: {
      center_torso: 10,
      left_torso: 7,
      right_torso: 7,
    },
    structure: {
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 16,
      left_torso_rear: 12,
      right_torso_rear: 12,
    },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    ...overrides,
  };
}

describe('resolveDamage - Head Destruction', () => {
  it('should destroy unit when head is destroyed', () => {
    const state = createTestDamageState({
      armor: {
        ...createTestDamageState().armor,
        head: 0,
      },
      structure: {
        ...createTestDamageState().structure,
        head: 1,
      },
    });

    const result = resolveDamage(state, 'head', 3);
    expect(result.result.unitDestroyed).toBe(true);
    expect(result.result.destructionCause).toBe('head_destroyed');
  });
});

describe('resolveDamage - Pilot Damage on Head Hit', () => {
  it('should inflict pilot damage when head takes any damage', () => {
    const state = createTestDamageState();
    const result = resolveDamage(state, 'head', 3);

    expect(result.result.pilotDamage).toBeDefined();
    expect(result.result.pilotDamage!.woundsInflicted).toBe(1);
  });

  it('should not inflict pilot damage for non-head locations', () => {
    const state = createTestDamageState();
    const result = resolveDamage(state, 'center_torso', 10);

    expect(result.result.pilotDamage).toBeUndefined();
  });
});
