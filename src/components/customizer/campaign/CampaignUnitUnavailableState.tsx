import React from 'react';

/** Shows why the unit cannot be refit; with no reason, names the unit. */
export function CampaignUnitUnavailableState({
  onReturn,
  reason,
  unitId,
}: {
  readonly onReturn: () => void;
  readonly reason: string | null;
  readonly unitId: string;
}): React.ReactElement {
  return (
    <div className="bg-surface-deep flex min-h-screen items-center justify-center">
      <div className="text-text-theme-secondary p-8 text-center">
        <p className="text-card mb-2">Campaign unit unavailable</p>
        <p className="mb-4 text-sm">
          {reason ??
            `The campaign unit ${unitId} could not be loaded for refit.`}
        </p>
        <button
          onClick={onReturn}
          className="bg-accent text-surface-deep hover:bg-accent-hover rounded-control px-4 py-2 transition-colors"
        >
          Return to Campaign
        </button>
      </div>
    </div>
  );
}
