/**
 * @spec openspec/specs/validation-patterns/spec.md
 * @spec openspec/specs/toast-notifications/spec.md
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ToastProvider, toast } from '@/components/shared/Toast';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationError,
  UnitCategory,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';

import type { UnitValidationState } from '../useUnitValidation';

import { useValidationToast } from '../useValidationToast';

const overweight: IUnitValidationError = {
  ruleId: 'mass',
  ruleName: 'Weight',
  field: 'tonnage',
  category: ValidationCategory.WEIGHT,
  message: 'Unit exceeds maximum tonnage by 7.0 tons (107.0/100 tons)',
  severity: UnitValidationSeverity.CRITICAL_ERROR,
};
const unplaced: IUnitValidationError = {
  ruleId: 'placement',
  ruleName: 'Placement',
  field: 'criticalSlots.one',
  category: ValidationCategory.SLOTS,
  message: 'Laser needs a location.',
  severity: UnitValidationSeverity.ERROR,
};

function state(...errors: IUnitValidationError[]): UnitValidationState {
  const criticalErrorCount = errors.filter(
    (e) => e.severity === UnitValidationSeverity.CRITICAL_ERROR,
  ).length;
  const status = {
    isValid: !errors.length,
    hasCriticalErrors: criticalErrorCount > 0,
    warningCount: 0,
    infoCount: 0,
  };
  return {
    ...status,
    status: errors.length ? 'error' : 'valid',
    errorCount: errors.length,
    isLoading: false,
    isValidating: false,
    result: {
      ...status,
      criticalErrorCount,
      errorCount: errors.length - criticalErrorCount,
      totalExecutionTime: 1,
      validatedAt: '2026-12-14',
      unitType: UnitType.BATTLEMECH,
      unitCategory: UnitCategory.MECH,
      truncated: false,
      results: [
        {
          ruleId: 'construction',
          ruleName: 'Construction',
          passed: !errors.length,
          errors,
          warnings: [],
          infos: [],
          executionTime: 1,
        },
      ],
    },
  };
}

function open(start = state()) {
  const onNavigate = jest.fn();
  function Editor({ validation }: { validation: UnitValidationState }) {
    useValidationToast(validation, { onNavigate });
    return null;
  }
  const tree = (validation: UnitValidationState | null) => (
    <ToastProvider>
      {validation && <Editor validation={validation} />}
    </ToastProvider>
  );
  const { rerender } = render(tree(start));
  return {
    edit: (...errors: IUnitValidationError[]) =>
      rerender(tree(state(...errors))),
    close: () => rerender(tree(null)),
    onNavigate,
  };
}

it('points to the newly failing mount even if an earlier mount has the same rule', () => {
  const { edit, onNavigate } = open(state(unplaced));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  edit(unplaced, {
    ...unplaced,
    field: 'criticalSlots.two',
    message: 'PPC needs a location.',
  });
  expect(screen.getByRole('alert')).toHaveTextContent('PPC needs a location.');
  fireEvent.click(screen.getByRole('button', { name: 'Go to Critical Slots' }));
  expect(onNavigate).toHaveBeenCalledWith('criticals');
});

it('retires the earlier edit and its action without losing unrelated notifications', () => {
  const { edit, close } = open();
  act(() => toast({ message: 'Campaign saved', variant: 'success' }));
  edit(overweight, unplaced);
  expect(screen.getByRole('button', { name: 'Go to Equipment' })).toBeVisible();
  edit(
    { ...overweight, message: 'Unit exceeds maximum tonnage by 14.0 tons' },
    unplaced,
    {
      ...unplaced,
      field: 'criticalSlots.two',
      message: 'PPC needs a location.',
    },
  );
  expect(screen.queryByText(/7.0 t/)).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Go to Critical Slots' }),
  ).toBeVisible();
  expect(screen.getAllByRole('alert')).toHaveLength(2);
  close();
  expect(screen.getByRole('alert')).toHaveTextContent('Campaign saved');
});

it('withdraws a resolved warning immediately even if the auto-dismiss timer is running', () => {
  const { edit } = open();
  edit(unplaced);
  expect(screen.getByRole('alert')).toBeVisible();
  edit();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('keeps an unchanged error visible and dismisses it on the original schedule', () => {
  jest.useFakeTimers();
  try {
    const { edit } = open();
    edit(overweight);
    act(() => jest.advanceTimersByTime(3200));
    edit({ ...overweight });
    expect(screen.getByRole('alert')).toBeVisible();
    act(() => jest.advanceTimersByTime(3000));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});
