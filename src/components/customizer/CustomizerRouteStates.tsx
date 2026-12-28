/** What the customizer page shows instead of an editor. */
import React from 'react';

import { CustomizerLoadingSkeleton } from './CustomizerLoadingSkeleton';

export function LoadingCustomizerState(): React.ReactElement {
  return (
    <CustomizerLoadingSkeleton
      label="Loading customizer"
      className="min-h-screen"
    />
  );
}

export function InvalidUnitState({
  onNavigateToIndex,
}: {
  readonly onNavigateToIndex: () => void;
}): React.ReactElement {
  return (
    <div className="bg-surface-deep flex min-h-screen items-center justify-center">
      <div className="text-text-theme-secondary p-8 text-center">
        <p className="text-card mb-2">Invalid unit ID</p>
        <p className="mb-4 text-sm">The requested unit could not be found.</p>
        <button
          onClick={onNavigateToIndex}
          className="bg-accent text-surface-deep hover:bg-accent-hover rounded-control px-4 py-2 transition-colors"
        >
          Go to Customizer
        </button>
      </div>
    </div>
  );
}
