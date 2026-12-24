import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Notice } from '@/components/ui/Notice';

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

  const displayedErrorCount = errorCount || 1;
  const errorLabel = `${displayedErrorCount} construction error${displayedErrorCount === 1 ? '' : 's'}`;
  return (
    <Notice>
      {blockedReason ||
        (isValid
          ? null
          : `Fix ${errorLabel} before saving. Cancel to keep editing your draft.`)}
    </Notice>
  );
}
