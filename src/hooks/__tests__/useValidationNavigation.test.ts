/**
 * Tests for useValidationNavigation hook
 */

import { renderHook } from '@testing-library/react';

import { UnitValidationState } from '@/hooks/useUnitValidation';
import { useValidationNavigation } from '@/hooks/useValidationNavigation';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitValidationSeverity,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

function createMockError(category: ValidationCategory) {
  return {
    ruleId: 'TEST-001',
    ruleName: 'Test Rule',
    severity: UnitValidationSeverity.ERROR,
    category,
    message: 'Test error message',
  };
}

/** One failed rule per inner list, with one error for each of its categories. */
function createMockValidationState(
  categoriesByRule: ValidationCategory[][],
): UnitValidationState {
  const results = categoriesByRule.map((categories, i) => ({
    ruleId: `RULE-${i}`,
    ruleName: `Rule ${i}`,
    passed: false,
    errors: categories.map(createMockError),
    warnings: [],
    infos: [],
    executionTime: 1,
  }));
  const summary = {
    isValid: false,
    hasCriticalErrors: false,
    errorCount: categoriesByRule.flat().length,
    warningCount: 0,
    infoCount: 0,
  };

  return {
    ...summary,
    status: 'error',
    isLoading: false,
    isValidating: false,
    result: {
      ...summary,
      results,
      criticalErrorCount: 0,
      totalExecutionTime: results.length,
      validatedAt: new Date().toISOString(),
      unitType: UnitType.BATTLEMECH,
      unitCategory: UnitCategory.MECH,
      truncated: false,
    },
  };
}

describe('useValidationNavigation', () => {
  describe('errorsByTab', () => {
    it('should count errors on the tab where they are fixed', () => {
      const validation = createMockValidationState([
        [ValidationCategory.WEIGHT],
        [ValidationCategory.ARMOR],
        [ValidationCategory.SLOTS],
      ]);

      const { result } = renderHook(() => useValidationNavigation(validation));

      // Weight is fixed by removing equipment (first fix tab), not on Structure.
      expect(result.current.errorsByTab.equipment.errors).toBe(1);
      expect(result.current.errorsByTab.structure.errors).toBe(0);
      expect(result.current.errorsByTab.armor.errors).toBe(1);
      expect(result.current.errorsByTab.criticals.errors).toBe(1);
    });

    it('should map MOVEMENT category to structure tab', () => {
      const validation = createMockValidationState([
        [ValidationCategory.MOVEMENT],
      ]);

      const { result } = renderHook(() => useValidationNavigation(validation));

      expect(result.current.errorsByTab.structure.errors).toBe(1);
    });

    it('should aggregate multiple errors in same category', () => {
      const validation = createMockValidationState([
        [
          ValidationCategory.ARMOR,
          ValidationCategory.ARMOR,
          ValidationCategory.ARMOR,
        ],
      ]);

      const { result } = renderHook(() => useValidationNavigation(validation));

      expect(result.current.errorsByTab.armor.errors).toBe(3);
    });
  });
});
