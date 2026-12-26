/**
 * ValidationSummary Component Tests
 *
 * Tests rendering of validation errors, warnings, and info messages.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import { UnitValidationState } from '@/hooks/useUnitValidation';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  UnitValidationSeverity,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

import { ValidationSummary } from '../ValidationSummary';

// =============================================================================
// Test Helpers
// =============================================================================

function createValidationState(
  overrides: Partial<UnitValidationState> = {},
): UnitValidationState {
  return {
    status: 'valid',
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    isValid: true,
    hasCriticalErrors: false,
    result: null,
    isLoading: false,
    isValidating: false,
    ...overrides,
  };
}

function createValidationResult(
  errors: Array<{ message: string; severity?: UnitValidationSeverity }> = [],
  warnings: Array<{ message: string }> = [],
  infos: Array<{ message: string }> = [],
) {
  return {
    isValid: errors.length === 0,
    hasCriticalErrors: errors.some(
      (e) => e.severity === UnitValidationSeverity.CRITICAL_ERROR,
    ),
    results: [
      {
        ruleId: 'TEST-001',
        ruleName: 'Test Rule',
        passed: errors.length === 0,
        errors: errors.map((e, i) => ({
          ruleId: `TEST-ERR-${i}`,
          ruleName: 'Test Error Rule',
          severity: e.severity ?? UnitValidationSeverity.ERROR,
          category: ValidationCategory.WEIGHT,
          message: e.message,
        })),
        warnings: warnings.map((w, i) => ({
          ruleId: `TEST-WARN-${i}`,
          ruleName: 'Test Warning Rule',
          severity: UnitValidationSeverity.WARNING,
          category: ValidationCategory.WEIGHT,
          message: w.message,
        })),
        infos: infos.map((info, i) => ({
          ruleId: `TEST-INFO-${i}`,
          ruleName: 'Test Info Rule',
          severity: UnitValidationSeverity.INFO,
          category: ValidationCategory.WEIGHT,
          message: info.message,
        })),
        executionTime: 1,
      },
    ],
    criticalErrorCount: errors.filter(
      (e) => e.severity === UnitValidationSeverity.CRITICAL_ERROR,
    ).length,
    errorCount: errors.filter(
      (e) => e.severity !== UnitValidationSeverity.CRITICAL_ERROR,
    ).length,
    warningCount: warnings.length,
    infoCount: infos.length,
    totalExecutionTime: 1,
    validatedAt: new Date().toISOString(),
    unitType: UnitType.BATTLEMECH,
    unitCategory: UnitCategory.MECH,
    truncated: false,
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('ValidationSummary', () => {
  describe('warning state', () => {
    it('should show warning count badge', () => {
      const validation = createValidationState({
        status: 'warning',
        isValid: true,
        warningCount: 2,
        result: createValidationResult(
          [],
          [{ message: 'Warning 1' }, { message: 'Warning 2' }],
        ),
      });

      render(<ValidationSummary validation={validation} />);

      expect(
        screen.getByRole('button', { name: /\d+ warnings?, show issues/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /2 warnings, show issues/ }),
      ).toHaveTextContent('2 warnings');
    });

    it('should expand to show warning details', () => {
      const validation = createValidationState({
        status: 'warning',
        isValid: true,
        warningCount: 1,
        result: createValidationResult(
          [],
          [{ message: 'Consider adding more armor' }],
        ),
      });

      render(<ValidationSummary validation={validation} />);

      fireEvent.click(screen.getByRole('button'));

      expect(
        screen.getByText('Consider adding more armor'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Legal').querySelector('[data-icon-name="check"]'),
      ).toHaveClass('text-green-400');
    });
  });

  describe('info state', () => {
    it('should show info count badge', () => {
      const validation = createValidationState({
        status: 'info',
        isValid: true,
        infoCount: 1,
        result: createValidationResult(
          [],
          [],
          [{ message: 'Optional improvement available' }],
        ),
      });

      render(<ValidationSummary validation={validation} />);

      expect(
        screen.getByRole('button', { name: /\d+ notes?, show checks/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /1 note, show checks/ }),
      ).toHaveTextContent('1 note');
    });
  });

  describe('mixed issues', () => {
    it('should show all issue types', () => {
      const validation = createValidationState({
        status: 'error',
        isValid: false,
        errorCount: 1,
        warningCount: 2,
        infoCount: 1,
        result: createValidationResult(
          [{ message: 'Critical error' }],
          [{ message: 'Warning 1' }, { message: 'Warning 2' }],
          [{ message: 'Info message' }],
        ),
      });

      render(<ValidationSummary validation={validation} />);

      // One button names every severity, worst first.
      const status = screen.getByRole('button', {
        name: 'Unit: Not Legal · 1 error · 2 warnings · 1 note, show issues',
      });
      expect(status).toHaveTextContent(
        /^1 error\s*·\s*2 warnings\s*·\s*1 note$/,
      );
    });

    it('lists errors before warnings in one panel, each under its own heading', () => {
      const validation = createValidationState({
        status: 'error',
        isValid: false,
        errorCount: 1,
        warningCount: 1,
        result: createValidationResult(
          [{ message: 'This is an error' }],
          [{ message: 'This is a warning' }],
        ),
      });
      render(<ValidationSummary validation={validation} />);
      fireEvent.click(
        screen.getByRole('button', {
          name: /1 error · 1 warning, show issues/,
        }),
      );
      const errors = screen.getByRole('region', { name: 'Errors' });
      const warnings = screen.getByRole('region', { name: 'Warnings' });
      expect(
        errors.compareDocumentPosition(warnings) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(errors).toHaveTextContent('This is an error');
      expect(errors).not.toHaveTextContent('This is a warning');
      expect(warnings).toHaveTextContent('This is a warning');
    });
  });

  describe('openRequest', () => {
    const errorState = () =>
      createValidationState({
        status: 'error',
        isValid: false,
        errorCount: 1,
        result: createValidationResult([{ message: 'Test error' }]),
      });

    it('stays closed on first render and opens when the request rises', () => {
      const { rerender } = render(
        <ValidationSummary validation={errorState()} openRequest={0} />,
      );
      expect(screen.queryByRole('dialog')).toBeNull();

      rerender(<ValidationSummary validation={errorState()} openRequest={1} />);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('does not reopen a closed panel on an unrelated render', () => {
      const { rerender } = render(
        <ValidationSummary validation={errorState()} openRequest={1} />,
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      rerender(
        <ValidationSummary
          validation={errorState()}
          openRequest={1}
          className="x"
        />,
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('ValidationSummary truncation', () => {
  it('counts a single hidden issue in the singular', () => {
    const validation = createValidationState({
      status: 'warning',
      isValid: true,
      warningCount: 6,
      result: createValidationResult(
        [],
        [1, 2, 3, 4, 5, 6].map((n) => ({ message: `Warning ${n}` })),
      ),
    });

    render(<ValidationSummary validation={validation} />);
    fireEvent.click(
      screen.getByRole('button', { name: /6 warnings, show issues/ }),
    );

    expect(
      screen.getByRole('button', { name: '+1 more issue \u00b7 Show All' }),
    ).toBeInTheDocument();
  });
});
