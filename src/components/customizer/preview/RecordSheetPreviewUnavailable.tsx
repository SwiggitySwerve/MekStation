/**
 * Record-sheet preview fallback when the equipment catalog failed to load.
 */

import React from 'react';

import { getEquipmentDataUnavailableReason } from '../shared/unitStatStatus';

/** Shown instead of the sheet when the equipment catalog failed to load. */
export function RecordSheetPreviewUnavailable({
  className = '',
  error,
  onRetry,
}: {
  className?: string;
  error: Error | null;
  onRetry: () => void;
}): React.ReactElement {
  return (
    <div
      role="alert"
      className={`text-text-theme-primary flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`}
    >
      <p className="font-semibold">Record sheet preview unavailable</p>
      <p className="text-text-theme-secondary text-sm">
        {getEquipmentDataUnavailableReason(error?.message)}
        {error ? `: ${error.message}` : '.'}
      </p>
      <button
        type="button"
        className="bg-accent text-surface-deep min-h-11 rounded px-4"
        onClick={onRetry}
      >
        Retry equipment catalog
      </button>
    </div>
  );
}
