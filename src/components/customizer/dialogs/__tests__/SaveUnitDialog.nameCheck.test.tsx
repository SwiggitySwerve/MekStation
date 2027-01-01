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

const validate = jest.mocked(unitNameValidator.validateUnitName);
const suggest = jest.mocked(unitNameValidator.generateUniqueName);
const onSave = jest.fn();

const props = {
  isOpen: true,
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

const field = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label).value;
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const passTime = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

describe('SaveUnitDialog name check', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    // The library holds "Atlas AS7-D"; every other name is free.
    validate.mockImplementation(async (chassis, variant) => {
      const taken = chassis === 'Atlas' && variant === 'AS7-D';
      return {
        isValid: true,
        isCanonicalConflict: false,
        isCustomConflict: taken,
        conflictingUnitId: taken ? 'library-atlas' : undefined,
      };
    });
  });
  afterEach(() => jest.useRealTimers());

  it('shows, checks and saves a suggested name', async () => {
    suggest.mockResolvedValue({ chassis: 'Atlas', variant: 'AS7-D (2)' });
    render(<SaveUnitDialog {...props} currentUnitId="unit-1" />);
    await passTime(0);
    await press('Suggest');
    expect(suggest).toHaveBeenCalledWith('Atlas', 'AS7-D');
    expect(field('Variant Designation')).toBe('AS7-D (2)');
    expect(validate).toHaveBeenLastCalledWith('Atlas', 'AS7-D (2)', 'unit-1');
    expect(screen.getByText('Name is available')).toBeInTheDocument();
    await press('Save');
    expect(onSave).toHaveBeenCalledWith('Atlas', 'AS7-D (2)');
  });

  it('keeps the names and their conflict when no name can be suggested', async () => {
    suggest.mockRejectedValue(new Error('offline'));
    render(<SaveUnitDialog {...props} />);
    await passTime(0);
    await press('Suggest');
    expect(field('Variant Designation')).toBe('AS7-D');
    await press('Overwrite');
    expect(onSave).toHaveBeenCalledWith('Atlas', 'AS7-D', 'library-atlas');
  });

  it('checks once, 300 ms after the last keystroke', async () => {
    render(<SaveUnitDialog {...props} />);
    await passTime(0);
    validate.mockClear();
    type('Variant Designation', 'AS7-X');
    expect(screen.getByText('Checking availability...')).toBeInTheDocument();
    await passTime(299);
    type('Variant Designation', 'AS7-XY');
    await passTime(299);
    expect(validate).not.toHaveBeenCalled();
    await passTime(1);
    expect(validate.mock.calls).toEqual([['Atlas', 'AS7-XY', undefined]]);
    expect(screen.getByText('Name is available')).toBeInTheDocument();
  });

  it('asks for a name, not the server, when one is blank', async () => {
    render(<SaveUnitDialog {...props} />);
    await passTime(0);
    validate.mockClear();
    type('Variant Designation', ' ');
    await passTime(300);
    expect(validate).not.toHaveBeenCalled();
    expect(
      screen.getByText('Enter a chassis name and a variant to save.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says so when the check fails, and recovers with the next name', async () => {
    validate.mockRejectedValueOnce(new Error('offline'));
    render(<SaveUnitDialog {...props} />);
    await passTime(0);
    expect(screen.getByText('Failed to validate name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    type('Variant Designation', 'AS7-X');
    await passTime(300);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('drops a queued check when the dialog closes', async () => {
    const { rerender } = render(<SaveUnitDialog {...props} />);
    await passTime(0);
    type('Variant Designation', 'AS7-X');
    rerender(<SaveUnitDialog {...props} isOpen={false} />);
    validate.mockClear();
    await passTime(300);
    expect(validate).not.toHaveBeenCalled();
  });
});
