/**
 * Validation Navigation Hook
 *
 * Provides derived validation state per tab.
 */

import { useMemo } from 'react';

import { UnitValidationState } from '@/hooks/useUnitValidation';
import {
  countValidationIssuesByTab,
  ValidationCountsByTab,
} from '@/utils/validation/validationNavigation';

export interface UseValidationNavigationResult {
  errorsByTab: ValidationCountsByTab;
}

export function useValidationNavigation(
  validation: UnitValidationState,
): UseValidationNavigationResult {
  // Each issue is counted on the tab where it is fixed.
  const errorsByTab = useMemo<ValidationCountsByTab>(
    () => countValidationIssuesByTab(validation.result),
    [validation.result],
  );

  return {
    errorsByTab,
  };
}
