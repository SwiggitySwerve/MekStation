import { UnitValidationState } from '@/hooks/useUnitValidation';

/** A settled, valid validation state with no messages; overrides win. */
export function createValidationState(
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
