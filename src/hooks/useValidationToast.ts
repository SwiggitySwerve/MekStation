/**
 * Validation Toast Hook
 *
 * Shows toast notifications when new critical/error validation issues appear.
 * Provides action buttons to navigate to the relevant tab.
 *
 * @spec openspec/specs/validation-patterns/spec.md
 */

import { useEffect, useRef } from 'react';

import { formatValidationMessage } from '@/components/customizer/shared/validationMessageFormatting';
import { useToast } from '@/components/shared/Toast';
import { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import { UnitValidationState } from '@/hooks/useUnitValidation';
import {
  IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import {
  getPrimaryFixTab,
  getTabLabel,
} from '@/utils/validation/validationNavigation';

interface UseValidationToastOptions {
  onNavigate?: (tabId: CustomizerTabId) => void;
  enabled?: boolean;
}

/** One rule can flag several mounts and several copies can have the same name. */
function sameIssue(a: IUnitValidationError, b: IUnitValidationError): boolean {
  return (
    a.ruleId === b.ruleId &&
    a.field === b.field &&
    a.severity === b.severity &&
    a.message === b.message
  );
}

function newIssue(
  previous: readonly IUnitValidationError[],
  current: readonly IUnitValidationError[],
  severity: UnitValidationSeverity,
): IUnitValidationError | undefined {
  const before = previous.filter((error) => error.severity === severity);
  const after = current.filter((error) => error.severity === severity);
  if (after.length <= before.length) return;
  // Consume one occurrence at a time, including repeated identical diagnostics.
  for (const error of after) {
    const index = before.findIndex((old) => sameIssue(old, error));
    if (index === -1) return error;
    before.splice(index, 1);
  }
  return undefined;
}

export function useValidationToast(
  validation: UnitValidationState,
  options: UseValidationToastOptions = {},
): void {
  const { onNavigate, enabled = true } = options;
  const { showToast, dismissToast } = useToast();
  const previous = useRef<readonly IUnitValidationError[] | null>(null);
  const shown = useRef<{ id: string; error: IUnitValidationError } | null>(
    null,
  );

  useEffect(
    () => () => {
      if (shown.current) dismissToast(shown.current.id);
    },
    [dismissToast],
  );

  useEffect(() => {
    const errors =
      enabled && validation.result && !validation.isValidating
        ? validation.result.results.flatMap((rule) => rule.errors)
        : null;
    const before = previous.current;
    if (!validation.isValidating || !enabled) previous.current = errors;

    const next =
      before && errors
        ? (newIssue(before, errors, UnitValidationSeverity.CRITICAL_ERROR) ??
          newIssue(before, errors, UnitValidationSeverity.ERROR))
        : undefined;

    const active = shown.current;
    if (
      active &&
      (next || !errors?.some((error) => sameIssue(error, active.error)))
    ) {
      dismissToast(active.id);
      shown.current = null;
    }
    if (!next) return;

    const critical = next.severity === UnitValidationSeverity.CRITICAL_ERROR;
    const tabId = getPrimaryFixTab(next.category);
    const id = showToast({
      message: formatValidationMessage(next.message),
      variant: critical ? 'error' : 'warning',
      duration: critical ? 6000 : 4000,
      action: onNavigate
        ? {
            label: `Go to ${getTabLabel(tabId)}`,
            onClick: () => onNavigate(tabId),
          }
        : undefined,
    });
    shown.current = { id, error: next };
  }, [
    validation.result,
    validation.isValidating,
    enabled,
    showToast,
    dismissToast,
    onNavigate,
  ]);
}
