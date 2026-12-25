/**
 * Unit Validation Initialization Tests
 *
 * Comprehensive tests for validation rule initialization and registration.
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitCategory } from '@/types/validation/UnitValidationInterfaces';

import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
  areRulesInitialized,
} from '../initializeUnitValidation';
import { BATTLEMECH_RULES } from '../rules/battlemech/BattleMechRules';
import { EQUIPMENT_UNIT_TYPE_RULES } from '../rules/equipment/EquipmentUnitTypeRules';
import { MECH_CATEGORY_RULES } from '../rules/mech/MechCategoryRules';
// Import rule sets to verify counts
import { UNIVERSAL_VALIDATION_RULES } from '../rules/universal/UniversalValidationRules';
import { getUnitValidationRegistry } from '../UnitValidationRegistry';

// =============================================================================
// Setup and Teardown
// =============================================================================

describe('Unit Validation Initialization', () => {
  beforeEach(() => {
    // Reset state before each test
    resetUnitValidationRules();
  });

  afterEach(() => {
    // Clean up after each test
    resetUnitValidationRules();
  });

  // =============================================================================
  // areRulesInitialized Tests
  // =============================================================================

  describe('areRulesInitialized', () => {
    it('should return false before initialization', () => {
      expect(areRulesInitialized()).toBe(false);
    });

    it('should return true after initialization', () => {
      initializeUnitValidationRules();

      expect(areRulesInitialized()).toBe(true);
    });

    it('should return false after reset', () => {
      initializeUnitValidationRules();
      resetUnitValidationRules();

      expect(areRulesInitialized()).toBe(false);
    });
  });

  // =============================================================================
  // initializeUnitValidationRules Tests
  // =============================================================================

  describe('initializeUnitValidationRules', () => {
    it('should initialize all rules successfully', () => {
      expect(() => initializeUnitValidationRules()).not.toThrow();
      expect(areRulesInitialized()).toBe(true);
    });

    it('should be idempotent - multiple calls should not re-register rules', () => {
      const registry = getUnitValidationRegistry();
      const counts = () => [
        registry.getRulesForUnitType(UnitType.BATTLEMECH).length,
        registry.getUniversalRules().length,
        registry.getCategoryRules(UnitCategory.MECH).length,
      ];

      initializeUnitValidationRules();
      const firstCounts = counts();

      initializeUnitValidationRules();

      expect(counts()).toEqual(firstCounts);
    });

    it('should register universal rules', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();
      const universalRules = registry.getUniversalRules();

      // Universal rules count should match expected
      expect(universalRules.length).toBeGreaterThanOrEqual(
        UNIVERSAL_VALIDATION_RULES.length,
      );
    });

    it('should register mech category rules', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();
      const mechRules = registry.getCategoryRules(UnitCategory.MECH);

      expect(mechRules.length).toBeGreaterThanOrEqual(
        MECH_CATEGORY_RULES.length,
      );
    });

    it('should register BattleMech unit type rules', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();
      const battlemechRules = registry.getUnitTypeRules(UnitType.BATTLEMECH);

      expect(battlemechRules.length).toBeGreaterThanOrEqual(
        BATTLEMECH_RULES.length,
      );
    });

    it('should register OmniMech unit type rules (same as BattleMech)', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();
      const omnimechRules = registry.getUnitTypeRules(UnitType.OMNIMECH);

      // OmniMech should have same BattleMech rules
      expect(omnimechRules.length).toBeGreaterThanOrEqual(
        BATTLEMECH_RULES.length,
      );
    });

    it('should register equipment rules as universal', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();
      const universalRules = registry.getUniversalRules();

      // Equipment rules are registered as universal
      const hasEquipmentRules = EQUIPMENT_UNIT_TYPE_RULES.every((equipRule) =>
        universalRules.some((r) => r.id === equipRule.id),
      );
      expect(hasEquipmentRules).toBe(true);
    });
  });

  // =============================================================================
  // resetUnitValidationRules Tests
  // =============================================================================

  describe('resetUnitValidationRules', () => {
    it('should reset initialization flag', () => {
      initializeUnitValidationRules();
      expect(areRulesInitialized()).toBe(true);

      resetUnitValidationRules();

      expect(areRulesInitialized()).toBe(false);
    });

    it('should clear the registry', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      // Verify rules exist before reset
      const rulesBeforeReset = registry.getUniversalRules();
      expect(rulesBeforeReset.length).toBeGreaterThan(0);

      resetUnitValidationRules();

      // Verify rules are cleared after reset
      const rulesAfterReset = registry.getUniversalRules();
      expect(rulesAfterReset.length).toBe(0);
    });

    it('should allow re-initialization after reset', () => {
      initializeUnitValidationRules();
      resetUnitValidationRules();

      expect(() => initializeUnitValidationRules()).not.toThrow();
      expect(areRulesInitialized()).toBe(true);
    });

    it('should restore registry to initial state', () => {
      initializeUnitValidationRules();
      resetUnitValidationRules();

      const registry = getUnitValidationRegistry();

      expect(registry.getUniversalRules().length).toBe(0);
      expect(registry.getCategoryRules(UnitCategory.MECH).length).toBe(0);
      expect(registry.getCategoryRules(UnitCategory.VEHICLE).length).toBe(0);
      expect(registry.getCategoryRules(UnitCategory.AEROSPACE).length).toBe(0);
      expect(registry.getCategoryRules(UnitCategory.PERSONNEL).length).toBe(0);
      expect(registry.getUnitTypeRules(UnitType.BATTLEMECH).length).toBe(0);
      expect(registry.getUnitTypeRules(UnitType.OMNIMECH).length).toBe(0);
    });

    it('should be safe to call multiple times', () => {
      resetUnitValidationRules();
      resetUnitValidationRules();
      resetUnitValidationRules();

      expect(areRulesInitialized()).toBe(false);
    });

    it('should be safe to call before initialization', () => {
      expect(() => resetUnitValidationRules()).not.toThrow();
      expect(areRulesInitialized()).toBe(false);
    });
  });

  // =============================================================================
  // Integration Tests
  // =============================================================================

  describe('Integration Tests', () => {
    it('should make rules available for unit validation after initialization', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      // BattleMech should have universal + mech category + battlemech type rules
      const battlemechRules = registry.getRulesForUnitType(UnitType.BATTLEMECH);
      expect(battlemechRules.length).toBeGreaterThan(0);

      // All rules should have required properties
      for (const rule of battlemechRules) {
        expect(rule.id).toBeDefined();
        expect(rule.name).toBeDefined();
        expect(typeof rule.validate).toBe('function');
      }
    });

    it('should make rules available for vehicle validation after initialization', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      const vehicleRules = registry.getRulesForUnitType(UnitType.VEHICLE);
      expect(vehicleRules.length).toBeGreaterThan(0);
    });

    it('should make rules available for infantry validation after initialization', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      const infantryRules = registry.getRulesForUnitType(UnitType.INFANTRY);
      expect(infantryRules.length).toBeGreaterThan(0);
    });

    it('should make rules available for battle armor validation after initialization', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      const battleArmorRules = registry.getRulesForUnitType(
        UnitType.BATTLE_ARMOR,
      );
      expect(battleArmorRules.length).toBeGreaterThan(0);
    });

    it('should allow looking up specific rules by ID after initialization', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      // Look up a known universal rule
      if (UNIVERSAL_VALIDATION_RULES.length > 0) {
        const firstUniversalRuleId = UNIVERSAL_VALIDATION_RULES[0].id;
        const rule = registry.getRule(firstUniversalRuleId);
        expect(rule).toBeDefined();
        expect(rule?.id).toBe(firstUniversalRuleId);
      }
    });

    it('should preserve hierarchy order and priority within each level', () => {
      initializeUnitValidationRules();
      const registry = getUnitValidationRegistry();

      const rules = registry.getRulesForUnitType(UnitType.BATTLEMECH);
      const levelByRuleId = new Map<string, number>();

      for (const rule of registry.getUniversalRules()) {
        levelByRuleId.set(rule.id, 0);
      }
      for (const rule of registry.getCategoryRules(UnitCategory.MECH)) {
        levelByRuleId.set(rule.id, 1);
      }
      for (const rule of registry.getUnitTypeRules(UnitType.BATTLEMECH)) {
        levelByRuleId.set(rule.id, 2);
      }

      // Rules must execute by hierarchy level first, then priority within a level.
      let previousLevel = -1;
      let previousPriority = -Infinity;
      for (const rule of rules) {
        const level = levelByRuleId.get(rule.id);
        expect(level).toBeDefined();

        if (level !== previousLevel) {
          expect(level).toBeGreaterThan(previousLevel);
          previousLevel = level!;
          previousPriority = -Infinity;
        }
        expect(rule.priority).toBeGreaterThanOrEqual(previousPriority);
        previousPriority = rule.priority;
      }

      expect(previousLevel).toBe(2);
    });
  });

  // =============================================================================
  // Edge Cases
  // =============================================================================

  describe('Edge Cases', () => {
    it('should handle rapid init/reset cycles', () => {
      for (let i = 0; i < 10; i++) {
        initializeUnitValidationRules();
        expect(areRulesInitialized()).toBe(true);
        resetUnitValidationRules();
        expect(areRulesInitialized()).toBe(false);
      }
    });

    it('should maintain rule integrity after multiple reinitializations', () => {
      initializeUnitValidationRules();
      const firstRules = getUnitValidationRegistry().getRulesForUnitType(
        UnitType.BATTLEMECH,
      );
      const firstRuleIds = firstRules.map((r) => r.id).sort();

      resetUnitValidationRules();
      initializeUnitValidationRules();
      const secondRules = getUnitValidationRegistry().getRulesForUnitType(
        UnitType.BATTLEMECH,
      );
      const secondRuleIds = secondRules.map((r) => r.id).sort();

      expect(secondRuleIds).toEqual(firstRuleIds);
    });

    it('should work correctly with registry singleton', () => {
      const registry1 = getUnitValidationRegistry();
      initializeUnitValidationRules();
      const registry2 = getUnitValidationRegistry();

      // Both should reference the same instance
      expect(registry1).toBe(registry2);

      // Rules should be visible through both references
      expect(registry1.getUniversalRules().length).toBeGreaterThan(0);
      expect(registry2.getUniversalRules().length).toBeGreaterThan(0);
    });
  });
});
