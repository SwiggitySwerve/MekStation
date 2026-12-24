/** What a journey costs and what waits at its end, beside the star map. */
import React from 'react';

import type { IStarmapSystemLens } from '@/lib/starmap/starmapTravelLenses';
import type { IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';

export function Metric({
  label,
  testId,
  value,
}: {
  readonly label: string;
  readonly testId: string;
  readonly value: string;
}): React.ReactElement {
  return (
    <div className="border-border-theme-subtle bg-background-theme rounded border px-3 py-2 text-sm">
      <div className="text-text-theme-secondary text-xs font-semibold tracking-wider uppercase">
        {label}
      </div>
      <div className="text-text-theme-primary font-mono" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

export function StarmapPreviewDetails({
  preview,
}: {
  readonly preview: IStarmapTravelPreview | null;
}): React.ReactElement {
  if (!preview) {
    return (
      <div
        className="text-text-theme-secondary text-sm"
        data-testid="starmap-travel-preview"
      >
        No route selected.
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm" data-testid="starmap-travel-preview">
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          label="Travel fees"
          value={preview.travelFees.format()}
          testId="starmap-travel-fees"
        />
        <Metric
          label="Upkeep"
          value={preview.dailyCosts.format()}
          testId="starmap-daily-costs"
        />
        <Metric
          label="Projected funds"
          value={preview.projectedFunds.format()}
          testId="starmap-projected-funds"
        />
      </div>
      {preview.employerShare ? (
        <p className="text-text-theme-secondary">
          Your employer there pays {Math.round(preview.employerShare * 100)}% of
          the journey. The travel fees show your part.
        </p>
      ) : null}

      {preview.reasons.length > 0 ? (
        <ul className="text-danger space-y-1" data-testid="starmap-blockers">
          {preview.reasons.map((reason) => (
            <li key={reason}>{formatTravelReason(reason)}</li>
          ))}
        </ul>
      ) : null}

      {preview.routeLegs.length > 0 ? (
        <div>
          <div className="text-text-theme-secondary text-xs font-semibold uppercase">
            Route: {formatDistance(preview.distanceLy)} Light-Years
          </div>
          <ol
            className="text-text-theme-primary mt-1 flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto font-mono"
            data-testid="starmap-route"
          >
            {preview.routeLegs.map((leg) => (
              <li key={leg.index} data-testid="starmap-route-leg">
                {leg.index}. {leg.toLabel}{' '}
                <span className="text-text-theme-secondary text-xs">
                  {formatDistance(leg.distanceLy)} LY
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {preview.routeContracts.length > 0 ? (
        <div className="border-accent bg-accent/15 rounded border-l-4 px-3 py-2">
          <div className="text-accent text-xs font-semibold uppercase">
            Contracts on This Route
          </div>
          <ul
            className="text-text-theme-primary mt-1 space-y-1"
            data-testid="starmap-route-contracts"
          >
            {preview.routeContracts.map((contract) => (
              <li key={contract.missionId}>
                <span className="font-semibold">{contract.missionName}</span>:{' '}
                {contract.systemName},{' '}
                {contract.isAtDestination
                  ? 'your destination'
                  : `on the way, jump ${contract.jump}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview.deadlineWarnings.length > 0 ? (
        <div
          className="border-warning/40 bg-warning/10 rounded border px-3 py-2 text-xs"
          data-testid="starmap-deadline-warning"
        >
          {preview.deadlineWarnings[0].missionName} is projected{' '}
          {preview.deadlineWarnings[0].daysLate} day(s) late.
        </div>
      ) : null}

      <div className="text-text-theme-secondary text-xs">
        Repair: {preview.progressSummary.repairProgressEvents} progress,{' '}
        {preview.progressSummary.repairCompletedEvents} complete,{' '}
        {preview.progressSummary.repairBlockedEvents} blocked. Medical:{' '}
        {preview.progressSummary.medicalSummary}
      </div>
    </div>
  );
}

export function StarmapLensDetails({
  lens,
  isCurrentSystem,
}: {
  readonly lens: IStarmapSystemLens | undefined;
  readonly isCurrentSystem: boolean;
}): React.ReactElement {
  if (!lens) {
    return (
      <div
        className="text-text-theme-secondary text-sm"
        data-testid="starmap-lens-panel"
      >
        No destination lens.
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm" data-testid="starmap-lens-panel">
      <div>
        <div className="text-text-theme-secondary text-xs font-semibold tracking-wider uppercase">
          Selected destination
        </div>
        <div
          className="text-text-theme-primary font-mono"
          data-testid="starmap-selected-system"
        >
          {lens.systemName}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Faction"
          value={lens.faction}
          testId="starmap-lens-faction"
        />
        <Metric
          label="Risk"
          value={lens.riskLevel}
          testId="starmap-lens-risk"
        />
        <Metric
          label="Market"
          value={lens.marketQuality}
          testId="starmap-lens-market"
        />
        <Metric
          label="Contracts"
          value={String(lens.contractCount)}
          testId="starmap-lens-contracts"
        />
      </div>
      <div className="text-text-theme-secondary text-xs">
        {isCurrentSystem
          ? 'Current campaign location. Select another system to plan travel.'
          : lens.jumpsRequired === undefined
            ? 'No JumpShip can get there.'
            : lens.jumpsRequired === 1
              ? 'Single-jump reachable.'
              : `${lens.jumpsRequired} jump route.`}{' '}
        {lens.nearestDeadlineDate
          ? `Nearest deadline ${formatDate(lens.nearestDeadlineDate)}.`
          : 'No local deadline pressure.'}
      </div>
    </div>
  );
}

function formatDate(value: string | undefined): string {
  return value ? value.slice(0, 10) : '--';
}

export function formatTravelTimingMetric(
  preview: IStarmapTravelPreview | null,
  isCurrentSystemBlocker: boolean,
): string {
  if (!preview) return '--';
  const date = formatDate(
    isCurrentSystemBlocker ? preview.departureDate : preview.arrivalDate,
  );
  return isCurrentSystemBlocker ? `${date} (now)` : date;
}

function formatDistance(value: number): string {
  return value.toFixed(1);
}

export function formatTravelReason(reason: string | undefined): string {
  if (!reason) return 'Travel is not available for this destination.';
  const separator = reason.indexOf(':');
  return separator >= 0 ? reason.slice(separator + 1).trim() : reason;
}
