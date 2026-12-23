import {
  unit,
  run,
} from '@/services/validation/rules/equipment/__tests__/MissingAmmunitionRule.test-helpers';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import { getFixTabsForCategory } from '@/utils/validation/validationNavigation';

it('warns without making the unit illegal and navigates to Equipment', () => {
  const result = run(unit(['ac-20']));
  expect(result.errors).toEqual([]);
  expect(result.warnings).toEqual([
    expect.objectContaining({
      message: 'AC/20 has no ammunition',
      severity: UnitValidationSeverity.WARNING,
      category: ValidationCategory.EQUIPMENT,
      suggestion: 'Add AC/20 Ammo in Equipment',
    }),
  ]);
  expect(getFixTabsForCategory(result.warnings[0].category)).toEqual([
    'equipment',
  ]);
});
