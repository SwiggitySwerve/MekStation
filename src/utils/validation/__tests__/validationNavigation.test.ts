import { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import {
  CATEGORY_TAB_MAP,
  getTabForCategory,
  getTabLabel,
  getFixTabsForCategory,
  countValidationIssuesByTab,
  createEmptyValidationCounts,
} from '@/utils/validation/validationNavigation';

describe('validationNavigation', () => {
  describe('getFixTabsForCategory', () => {
    it('offers equipment and armor for weight issues; its own tab stays Structure', () => {
      expect(getFixTabsForCategory(ValidationCategory.WEIGHT)).toEqual([
        'equipment',
        'armor',
      ]);
      expect(getTabForCategory(ValidationCategory.WEIGHT)).toBe('structure');
    });

    it('offers the owning tab for every other category', () => {
      for (const category of Object.values(ValidationCategory)) {
        if (category === ValidationCategory.WEIGHT) continue;
        expect(getFixTabsForCategory(category)).toEqual([
          CATEGORY_TAB_MAP[category],
        ]);
      }
    });
  });

  describe('countValidationIssuesByTab', () => {
    const issue = (
      category: ValidationCategory,
      severity: UnitValidationSeverity,
    ) => ({
      id: 'x',
      ruleId: 'r',
      ruleName: 'Rule',
      severity,
      category,
      message: 'm',
    });

    it('returns empty counts without a result', () => {
      expect(countValidationIssuesByTab(null)).toEqual(
        createEmptyValidationCounts(),
      );
    });

    it('counts each issue once, on the tab where it is fixed', () => {
      const counts = countValidationIssuesByTab({
        results: [
          {
            ruleId: 'weight',
            ruleName: 'Weight',
            passed: false,
            errors: [
              issue(
                ValidationCategory.WEIGHT,
                UnitValidationSeverity.CRITICAL_ERROR,
              ),
            ],
            warnings: [
              issue(ValidationCategory.SLOTS, UnitValidationSeverity.WARNING),
            ],
            infos: [
              issue(ValidationCategory.HEAT, UnitValidationSeverity.INFO),
            ],
            executionTime: 0,
          },
        ],
      } as unknown as Parameters<typeof countValidationIssuesByTab>[0]);

      expect(counts.equipment).toEqual({ errors: 1, warnings: 0, infos: 1 });
      expect(counts.structure).toEqual({ errors: 0, warnings: 0, infos: 0 });
      expect(counts.armor.errors).toBe(0);
      expect(counts.criticals).toEqual({ errors: 0, warnings: 1, infos: 0 });
    });
  });

  describe('getTabForCategory', () => {
    it('should return structure as fallback for unknown category', () => {
      const unknownCategory = 'UNKNOWN' as ValidationCategory;
      expect(getTabForCategory(unknownCategory)).toBe('structure');
    });
  });

  describe('getTabLabel', () => {
    it('should return tab ID as fallback for unknown tab', () => {
      const unknownTab = 'unknown-tab' as CustomizerTabId;
      expect(getTabLabel(unknownTab)).toBe('unknown-tab');
    });
  });

  describe('createEmptyValidationCounts', () => {
    it('should initialize all counts to zero', () => {
      const counts = createEmptyValidationCounts();

      Object.values(counts).forEach((tabCounts) => {
        expect(tabCounts.errors).toBe(0);
        expect(tabCounts.warnings).toBe(0);
        expect(tabCounts.infos).toBe(0);
      });
    });

    it('should return a new object each time', () => {
      const counts1 = createEmptyValidationCounts();
      const counts2 = createEmptyValidationCounts();

      expect(counts1).not.toBe(counts2);

      counts1.structure.errors = 5;
      expect(counts2.structure.errors).toBe(0);
    });
  });
});
