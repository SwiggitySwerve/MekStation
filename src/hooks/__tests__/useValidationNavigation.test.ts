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

function createMockError(
  category: ValidationCategory,
  severity: UnitValidationSeverity = UnitValidationSeverity.ERROR,
) {
  return {
    ruleId: 'TEST-001',
    ruleName: 'Test Rule',
    severity,
    category,
    message: 'Test error message',
  };
}

function createMockValidationState(
  ruleResults: Array<{
    errors?: Array<{
      category: ValidationCategory;
      severity?: UnitValidationSeverity;
    }>;
    warnings?: Array<{ category: ValidationCategory }>;
    infos?: Array<{ category: ValidationCategory }>;
  }>,
): UnitValidationState {
  const results = ruleResults.map((r, i) => ({
    ruleId: `RULE-${i}`,
    ruleName: `Rule ${i}`,
    passed: (r.errors?.length ?? 0) === 0,
    errors: (r.errors ?? []).map((e) =>
      createMockError(e.category, e.severity ?? UnitValidationSeverity.ERROR),
    ),
    warnings: (r.warnings ?? []).map((w) =>
      createMockError(w.category, UnitValidationSeverity.WARNING),
    ),
    infos: (r.infos ?? []).map((inf) =>
      createMockError(inf.category, UnitValidationSeverity.INFO),
    ),
    executionTime: 1,
  }));

  const errorCount = results.reduce((sum, r) => sum + r.errors.length, 0);
  const warningCount = results.reduce((sum, r) => sum + r.warnings.length, 0);

  return {
    status: errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'valid',
    isValid: errorCount === 0,
    hasCriticalErrors: false,
    errorCount,
    warningCount,
    infoCount: results.reduce((sum, r) => sum + r.infos.length, 0),
    isLoading: false,
    isValidating: false,
    result: {
      isValid: errorCount === 0,
      hasCriticalErrors: false,
      results,
      criticalErrorCount: 0,
      errorCount,
      warningCount,
      infoCount: results.reduce((sum, r) => sum + r.infos.length, 0),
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
        { errors: [{ category: ValidationCategory.WEIGHT }] },
        { errors: [{ category: ValidationCategory.ARMOR }] },
        { errors: [{ category: ValidationCategory.SLOTS }] },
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
        { errors: [{ category: ValidationCategory.MOVEMENT }] },
      ]);

      const { result } = renderHook(() => useValidationNavigation(validation));

      expect(result.current.errorsByTab.structure.errors).toBe(1);
    });

    it('should aggregate multiple errors in same category', () => {
      const validation = createMockValidationState([
        {
          errors: [
            { category: ValidationCategory.ARMOR },
            { category: ValidationCategory.ARMOR },
            { category: ValidationCategory.ARMOR },
          ],
        },
      ]);

      const { result } = renderHook(() => useValidationNavigation(validation));

      expect(result.current.errorsByTab.armor.errors).toBe(3);
    });
  });
});
