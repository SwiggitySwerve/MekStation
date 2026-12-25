/**
 * Battle Chance Calculator Tests
 *
 * Tests for AtB battle chance calculation system including:
 * - BASE_BATTLE_CHANCE constants per combat role
 * - the fixed scenario-type roll offset (morale has no effect on it)
 * - checkForBattle() with injectable random function
 *
 * @module campaign/scenario/__tests__/battleChance
 */

import {
  CombatRole,
  type ICombatTeam,
} from '@/types/campaign/scenario/scenarioTypes';

import * as battleChanceModule from '../battleChance';
import {
  BASE_BATTLE_CHANCE,
  checkForBattle,
  SCENARIO_TYPE_ROLL_OFFSET,
  type RandomFn,
} from '../battleChance';

// =============================================================================
// Test Helpers
// =============================================================================

/**
 * Create a seeded random function that always returns a specific value.
 * Used for deterministic testing.
 *
 * @param value - The value to return (0-1 range)
 * @returns RandomFn that always returns the specified value
 */
const seededRandom =
  (value: number): RandomFn =>
  () =>
    value;

/**
 * Create a mock combat team for testing.
 *
 * @param role - Combat role for the team
 * @returns ICombatTeam with default values
 */
const createMockTeam = (role: CombatRole): ICombatTeam => ({
  forceId: 'test-force-001',
  role,
  battleChance: BASE_BATTLE_CHANCE[role],
});

// =============================================================================
// BASE_BATTLE_CHANCE Tests
// =============================================================================

describe('BASE_BATTLE_CHANCE', () => {
  it('should have 7 combat roles defined', () => {
    expect(Object.keys(BASE_BATTLE_CHANCE)).toHaveLength(7);
  });

  it('should have Maneuver role with 40% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.MANEUVER]).toBe(40);
  });

  it('should have Frontline role with 20% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.FRONTLINE]).toBe(20);
  });

  it('should have Patrol role with 60% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.PATROL]).toBe(60);
  });

  it('should have Training role with 10% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.TRAINING]).toBe(10);
  });

  it('should have Cadre role with 10% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.CADRE]).toBe(10);
  });

  it('should have Auxiliary role with 0% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.AUXILIARY]).toBe(0);
  });

  it('should have Reserve role with 0% chance', () => {
    expect(BASE_BATTLE_CHANCE[CombatRole.RESERVE]).toBe(0);
  });

  it('should have all values in 0-100 range', () => {
    Object.values(BASE_BATTLE_CHANCE).forEach((chance) => {
      expect(chance).toBeGreaterThanOrEqual(0);
      expect(chance).toBeLessThanOrEqual(100);
    });
  });
});

// =============================================================================
// Scenario-type roll offset (no morale effect)
// =============================================================================

describe('scenario-type roll offset', () => {
  it('is the fixed 1 that STALEMATE always had, the only level any run has used', () => {
    expect(SCENARIO_TYPE_ROLL_OFFSET).toBe(1);
  });

  it('has no morale-dependent form: calculateBattleTypeMod is gone', () => {
    // The pin has no morale roll modifier (the weekly AtB generator that had one is
    // retired, CampaignNewDayManager.java:2292-2293), so there is nothing to compute.
    expect(
      (battleChanceModule as Record<string, unknown>).calculateBattleTypeMod,
    ).toBeUndefined();
  });
});

// =============================================================================
// checkForBattle Tests
// =============================================================================

describe('checkForBattle', () => {
  describe('Maneuver role (40% chance)', () => {
    it('should return true when roll is within 40% (roll 0.39)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const random = seededRandom(0.39);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });

    it('should return false at exactly 40% boundary (roll 0.40)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const random = seededRandom(0.4);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });

    it('should return false when roll exceeds 40% (roll 0.41)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const random = seededRandom(0.41);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });

    it('should return true at 0% (roll 0.0)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const random = seededRandom(0.0);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });
  });

  describe('Patrol role (60% chance)', () => {
    it('should return true when roll is within 60% (roll 0.59)', () => {
      const team = createMockTeam(CombatRole.PATROL);
      const random = seededRandom(0.59);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });

    it('should return false when roll exceeds 60% (roll 0.61)', () => {
      const team = createMockTeam(CombatRole.PATROL);
      const random = seededRandom(0.61);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });
  });

  describe('Frontline role (20% chance)', () => {
    it('should return true when roll is within 20% (roll 0.19)', () => {
      const team = createMockTeam(CombatRole.FRONTLINE);
      const random = seededRandom(0.19);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });

    it('should return false when roll exceeds 20% (roll 0.21)', () => {
      const team = createMockTeam(CombatRole.FRONTLINE);
      const random = seededRandom(0.21);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });
  });

  describe('Training role (10% chance)', () => {
    it('should return true when roll is within 10% (roll 0.09)', () => {
      const team = createMockTeam(CombatRole.TRAINING);
      const random = seededRandom(0.09);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });

    it('should return false when roll exceeds 10% (roll 0.11)', () => {
      const team = createMockTeam(CombatRole.TRAINING);
      const random = seededRandom(0.11);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });
  });

  describe('Cadre role (10% chance)', () => {
    it('should return true when roll is within 10% (roll 0.09)', () => {
      const team = createMockTeam(CombatRole.CADRE);
      const random = seededRandom(0.09);

      const result = checkForBattle(team, random);
      expect(result).toBe(true);
    });

    it('should return false when roll exceeds 10% (roll 0.11)', () => {
      const team = createMockTeam(CombatRole.CADRE);
      const random = seededRandom(0.11);

      const result = checkForBattle(team, random);
      expect(result).toBe(false);
    });
  });

  describe('Auxiliary role (0% chance)', () => {
    it('should always return false regardless of roll', () => {
      const team = createMockTeam(CombatRole.AUXILIARY);

      expect(checkForBattle(team, seededRandom(0.0))).toBe(false);
      expect(checkForBattle(team, seededRandom(0.5))).toBe(false);
      expect(checkForBattle(team, seededRandom(1.0))).toBe(false);
    });
  });

  describe('Reserve role (0% chance)', () => {
    it('should always return false regardless of roll', () => {
      const team = createMockTeam(CombatRole.RESERVE);

      expect(checkForBattle(team, seededRandom(0.0))).toBe(false);
      expect(checkForBattle(team, seededRandom(0.5))).toBe(false);
      expect(checkForBattle(team, seededRandom(1.0))).toBe(false);
    });
  });

  describe('Deterministic behavior with seeded random', () => {
    it('should produce consistent results with same seed', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const seed = 0.35;

      const result1 = checkForBattle(team, seededRandom(seed));
      const result2 = checkForBattle(team, seededRandom(seed));

      expect(result1).toBe(result2);
    });
  });

  describe('Edge cases', () => {
    it('should handle random value of 0.0 (minimum)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const result = checkForBattle(team, seededRandom(0.0));

      expect(typeof result).toBe('boolean');
    });

    it('should handle random value of 0.99 (near maximum)', () => {
      const team = createMockTeam(CombatRole.MANEUVER);
      const result = checkForBattle(team, seededRandom(0.99));

      expect(typeof result).toBe('boolean');
    });

    it('should handle all 7 combat roles', () => {
      const roles = Object.values(CombatRole);
      const random = seededRandom(0.5);

      roles.forEach((role) => {
        const team = createMockTeam(role);
        const result = checkForBattle(team, random);
        expect(typeof result).toBe('boolean');
      });
    });
  });
});
