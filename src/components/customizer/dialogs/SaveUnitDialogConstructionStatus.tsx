import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

export interface ConstructionValidationState {
  isValid: boolean;
  isLoading: boolean;
  isValidating: boolean;
  errorCount: number;
  /** A settled reason the unit can't be saved that isn't a construction error. */
  blockedReason?: string;
}

export function SaveUnitDialogConstructionStatus({
  blockedReason,
  errorCount,
  isLoading,
  isValid,
  isValidating,
}: ConstructionValidationState): React.ReactElement | null {
  if (isLoading || isValidating) {
    return (
      <div className="text-text-theme-secondary flex items-center gap-2">
        <AppIcon name="loader" size="inline" className="animate-spin" />
        <span className="text-sm">Checking construction readiness...</span>
      </div>
    );
  }

  if (blockedReason) {
    return (
      <div className="flex items-start gap-2 text-red-400" role="alert">
        <AppIcon name="info" size="inline" />
        <span className="text-sm">{blockedReason}</span>
      </div>
    );
  }

  if (isValid) return null;

  const displayedErrorCount = errorCount || 1;
  const errorLabel = `${displayedErrorCount} construction error${displayedErrorCount === 1 ? '' : 's'}`;
  return (
    <div className="flex items-start gap-2 text-red-400" role="alert">
      <AppIcon name="info" size="inline" />
      <span className="text-sm">
        Fix {errorLabel} before saving. Cancel to keep editing your draft.
      </span>
    </div>
  );
}
