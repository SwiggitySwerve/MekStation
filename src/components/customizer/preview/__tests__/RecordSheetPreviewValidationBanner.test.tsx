/** @spec openspec/specs/record-sheet-export/spec.md */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { UnitValidationState } from '@/hooks/useUnitValidation';

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';

import { getStatusNotes } from '../../shared/unitStatStatus';
import { RecordSheetPreviewValidationBanner } from '../RecordSheetPreviewValidationBanner';

const ready: UnitValidationState = {
  status: 'valid',
  errorCount: 0,
  warningCount: 0,
  infoCount: 0,
  isValid: true,
  hasCriticalErrors: false,
  result: null,
  isLoading: false,
  isValidating: false,
};

function preview(validation: UnitValidationState, hot = false) {
  const onReview = jest.fn();
  const { container } = render(
    <RecordSheetPreviewValidationBanner
      validation={validation}
      notes={hot ? getStatusNotes(33, 22) : []}
      onReview={onReview}
    />,
  );
  return { container, onReview };
}

it('keeps the sheet clear when there are no issues', () => {
  expect(preview(ready).container).toBeEmptyDOMElement();
});

it('uses the status panel readout for a warning without a rule error', async () => {
  const user = userEvent.setup();
  const { onReview } = preview(ready, true);
  const action = screen.getByRole('button', {
    name: /Review issues.*Runs 11 heat over dissipation.*Legal.*Runs Hot \+11/,
  });
  expect(action).toHaveAttribute('aria-haspopup', 'dialog');
  expect(action).toHaveTextContent('Runs 11 heat over dissipation');
  expect(onReview).not.toHaveBeenCalled();
  action.focus();
  await user.keyboard(' ');
  expect(onReview).toHaveBeenCalledTimes(1);
});

it('keeps the highest priority title and includes heat in the same counts, without raw diagnostics', () => {
  const base = {
    ruleId: 'placement',
    ruleName: 'Placement',
    category: ValidationCategory.SLOTS,
    details: { internal: 'private-diagnostic' },
  };
  const result = {
    results: [
      {
        errors: [
          {
            ...base,
            severity: UnitValidationSeverity.ERROR,
            message: 'Laser needs a location.',
          },
          {
            ...base,
            severity: UnitValidationSeverity.CRITICAL_ERROR,
            message:
              'Unit exceeds maximum tonnage by 7.0 tons (107.0/100 tons)',
          },
        ],
        warnings: [],
        infos: [],
      },
    ],
  } as unknown as UnitValidationState['result'];
  preview(
    {
      ...ready,
      result,
      isValid: false,
      errorCount: 2,
      hasCriticalErrors: true,
    },
    true,
  );
  const action = screen.getByRole('button', {
    name: /Review issues.*Overweight by 7.0 t.*Not Legal.*2 errors.*1 warning/,
  });
  expect(action).toHaveTextContent('Overweight by 7.0 t');
  expect(action).not.toHaveTextContent('private-diagnostic');
  expect(action).not.toHaveTextContent('Laser needs a location');
});

it('explains a failed check instead of silently losing it', () => {
  preview({
    ...ready,
    isValid: false,
    errorCount: 1,
    status: 'error',
    hasCriticalErrors: true,
  });
  expect(
    screen.getByRole('button', {
      name: /Review issues.*Validation unavailable/,
    }),
  ).toBeInTheDocument();
});
