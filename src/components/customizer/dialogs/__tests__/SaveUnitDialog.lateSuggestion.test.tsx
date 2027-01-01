import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { SaveUnitDialog } from '@/components/customizer/dialogs/SaveUnitDialog';
import { unitNameValidator } from '@/services/units/UnitNameValidator';

jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: jest.fn(),
    generateUniqueName: jest.fn(),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));

const onSave = jest.fn();
const props = {
  isOpen: true,
  currentUnitId: 'unit-1',
  initialChassis: 'Atlas',
  initialVariant: 'AS7-D',
  constructionValidation: {
    isValid: true,
    isLoading: false,
    isValidating: false,
    errorCount: 0,
  },
  onSave,
  onCancel: jest.fn(),
};
/** The designs in the library, by full name. */
const LIBRARY: Readonly<Record<string, string>> = {
  'Atlas AS7-D': 'library-atlas',
  'Banshee AS7-D': 'library-banshee',
};

let answerSuggestion: () => Promise<void>;

const shownNames = () =>
  ['Chassis Name', 'Variant Designation'].map(
    (label) => screen.getByLabelText<HTMLInputElement>(label).value,
  );
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const passTime = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/** The dialog for "Atlas AS7-D", with a pressed Suggest still unanswered. */
async function openAndPressSuggest(extra: { lossTrackingUnknown?: true } = {}) {
  const view = render(<SaveUnitDialog {...props} {...extra} />);
  await passTime(0);
  await press('Suggest');
  return view;
}

// A suggestion is for the names the dialog showed when Suggest was pressed.
describe('SaveUnitDialog late name suggestion', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest
      .mocked(unitNameValidator.validateUnitName)
      .mockImplementation(async (chassis, variant) => {
        const conflictingUnitId = LIBRARY[`${chassis} ${variant}`];
        return {
          isValid: true,
          isCanonicalConflict: false,
          isCustomConflict: conflictingUnitId !== undefined,
          conflictingUnitId,
        };
      });
    jest.mocked(unitNameValidator.generateUniqueName).mockReturnValue(
      new Promise((resolve) => {
        answerSuggestion = () =>
          act(async () => resolve({ chassis: 'Atlas', variant: 'AS7-D (2)' }));
      }),
    );
  });
  afterEach(() => jest.useRealTimers());

  it('never changes names typed since, so Overwrite replaces the design named', async () => {
    await openAndPressSuggest();
    fireEvent.change(screen.getByLabelText('Chassis Name'), {
      target: { value: 'Banshee' },
    });
    await answerSuggestion();
    await passTime(300);
    await press('Overwrite');
    expect(onSave.mock.calls).toEqual([
      ['Banshee', 'AS7-D', 'library-banshee'],
    ]);
  });

  it('never reaches the dialog of another unit', async () => {
    const { rerender } = await openAndPressSuggest();
    rerender(<SaveUnitDialog {...props} isOpen={false} />);
    rerender(
      <SaveUnitDialog
        {...props}
        currentUnitId="unit-2"
        initialChassis="Commando"
        initialVariant="COM-2D"
      />,
    );
    await answerSuggestion();
    await passTime(300);
    expect(shownNames()).toEqual(['Commando', 'COM-2D']);
  });

  it('never reaches the same unit after the dialog was closed', async () => {
    const { rerender } = await openAndPressSuggest();
    rerender(<SaveUnitDialog {...props} isOpen={false} />);
    rerender(<SaveUnitDialog {...props} />);
    await answerSuggestion();
    expect(shownNames()).toEqual(['Atlas', 'AS7-D']);
  });

  it('never renames a design once Overwrite was pressed', async () => {
    await openAndPressSuggest({ lossTrackingUnknown: true });
    await press('Overwrite');
    await answerSuggestion();
    await press('Save anyway');
    expect(onSave.mock.calls).toEqual([['Atlas', 'AS7-D', 'library-atlas']]);
  });
});
