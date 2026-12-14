import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';

import { formatValidationMessage } from '../validationMessageFormatting';
import { describeIssue } from '../ValidationSummaryRows';

it.each([
  [
    'Unit exceeds maximum tonnage by 7.0 tons (107.0/100 tons)',
    'Unit exceeds maximum tonnage by 7.0 t (107.0 / 100.0 t).',
  ],
  ['Remove 7 tons of equipment', 'Remove 7.0 t of equipment.'],
  [
    'Total weight (107t) exceeds tonnage (100t)',
    'Total weight (107.0 t) exceeds tonnage (100.0 t).',
  ],
  ['Only 0.25 tons remaining', 'Only 0.25 t remaining.'],
  [
    'Unit exceeds maximum tonnage by 0.01 tons (50.01/50 tons)',
    'Unit exceeds maximum tonnage by 0.01 t (50.01 / 50.0 t).',
  ],
  [
    'Total weight (50.004/50 tons) is within limit',
    'Total weight (50.0 / 50.0 t) is within limit.',
  ],
  ['No critical slots available.', 'No critical slots available.'],
])('formats customizer validation copy: %s', (message, expected) => {
  expect(formatValidationMessage(message)).toBe(expected);
});

it('preserves hundredth-ton values in issue headings', () => {
  expect(
    describeIssue({
      ruleId: 'weight-over',
      ruleName: 'Weight Check',
      category: ValidationCategory.WEIGHT,
      severity: UnitValidationSeverity.ERROR,
      message: 'Unit weight exceeds maximum tonnage by 0.01 tons',
    }),
  ).toEqual({
    heading: 'Overweight by 0.01 t',
    fix: 'Remove equipment or armor.',
  });
  expect(
    describeIssue({
      ruleId: 'weight-note',
      ruleName: 'Weight Check',
      category: ValidationCategory.WEIGHT,
      severity: UnitValidationSeverity.WARNING,
      message: 'Only 0.25 t.',
    }),
  ).toEqual({
    heading: 'Only 0.25 t.',
  });
});
