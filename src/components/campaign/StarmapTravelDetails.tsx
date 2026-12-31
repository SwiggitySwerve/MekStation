/** What a journey costs and what waits at its end, beside the star map. */
import React, { useState } from 'react';

import type { IStarmapSystemLens } from '@/lib/starmap/starmapTravelLenses';
import type { IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { Button, Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { plural } from '@/utils/formatting/plural';

/** Stops shown before the last, and the longest route that shows them all. */
const FIRST_STOPS = 3;
const SHORT_ROUTE = 5;

/**
 * The stops of a journey. A long route shows its first three and its last until
 * the player asks for all of them.
 */
function RouteStops({
  legs,
}: {
  readonly legs: IStarmapTravelPreview['routeLegs'];
}): React.ReactElement {
  const destination = legs.at(-1)?.toLabel;
  // Kept by destination, so another journey starts short again.
  const [openFor, setOpenFor] = useState<string>();
  const isShort = legs.length > SHORT_ROUTE && openFor !== destination;
  const shown = isShort
    ? [...legs.slice(0, FIRST_STOPS), ...legs.slice(-1)]
    : legs;
  return (
    <>
      <ol
        className="text-text-theme-primary mt-1 flex flex-wrap gap-x-4 gap-y-1 tabular-nums"
        data-testid="starmap-route"
      >
        {shown.map((leg) => (
          <li key={leg.index} data-testid="starmap-route-leg">
            {leg.index}. {leg.toLabel}{' '}
            <span className="text-text-theme-secondary text-xs">
              {formatDistance(leg.distanceLy)} LY
              {leg.rechargeHours === undefined
                ? ''
                : `, ${formatDays(leg.rechargeHours)} days to recharge${
                    leg.hasRechargeStation ? ' at a station' : ''
                  }`}
            </span>
          </li>
        ))}
      </ol>
      {isShort && (
        <Button
          variant="secondary"
          className="mt-2"
          onClick={() => setOpenFor(destination)}
        >
          Show All {legs.length} Jumps
        </Button>
      )}
    </>
  );
}

/** The journey to the selected system: costs, route and what waits on it. */
export function StarmapPreviewDetails({
  preview,
}: {
  readonly preview: IStarmapTravelPreview;
}): React.ReactElement {
  return (
    <div className="space-y-3 text-sm">
      {preview.commandCircuit && preview.routeLegs.length > 1 ? (
        <p
          className="text-text-theme-secondary"
          data-testid="starmap-command-circuit"
        >
          This journey uses a command circuit, so the waits to recharge are much
          shorter.
        </p>
      ) : null}

      {preview.employerShare ? (
        <p className="text-text-theme-secondary">
          Your employer there pays {Math.round(preview.employerShare * 100)}% of
          the journey. The travel fees show your part.
        </p>
      ) : null}

      {preview.routeLegs.length > 0 ? (
        <div>
          <h3 className="text-text-theme-secondary text-xs font-semibold uppercase">
            Route: {formatDistance(preview.distanceLy)} Light-Years
          </h3>
          <RouteStops legs={preview.routeLegs} />
        </div>
      ) : null}

      {preview.routeContracts.length > 0 ? (
        <div className="border-accent bg-accent/15 rounded-control border-l-4 px-3 py-2">
          <h3 className="text-accent text-xs font-semibold uppercase">
            Contracts on This Route
          </h3>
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
        <Notice tone="warning" data-testid="starmap-deadline-warning">
          {preview.deadlineWarnings[0].missionName} is projected{' '}
          {plural(preview.deadlineWarnings[0].daysLate, 'day')} late.
        </Notice>
      ) : null}

      {preview.contractsLeft?.length ? (
        <Notice tone="warning" data-testid="starmap-contracts-left">
          If you leave now, this contract stops:{' '}
          {preview.contractsLeft.join(', ')}. It starts over, for its full
          length, on the day you are back.
        </Notice>
      ) : null}

      <p className="text-text-theme-secondary text-xs">
        Repair: {plural(preview.progressSummary.repairProgressUnits, 'unit')}{' '}
        worked on,{' '}
        {plural(preview.progressSummary.repairCompletedEvents, 'job')} complete,{' '}
        {plural(preview.progressSummary.repairBlockedUnits, 'unit')} waiting for
        parts. Medical: {preview.progressSummary.medicalSummary}
      </p>
    </div>
  );
}

/** After a value that no published book gives; read out in words. */
const DAGGER = (
  <>
    <span aria-hidden="true">†</span>
    <span className="sr-only"> no published source</span>
  </>
);

/**
 * On a phone the four facts of the system, all short, stand two to a row, so
 * that Approve Travel sits higher.
 */
const PHONE_COLUMNS =
  'max-sm:grid-cols-2 max-sm:[&>div:nth-child(n+5)]:col-span-2';

/** What waits in the selected system, and how far it is. */
export function StarmapLensDetails({
  lens,
  isCurrentSystem,
}: {
  readonly lens: IStarmapSystemLens | undefined;
  readonly isCurrentSystem: boolean;
}): React.ReactElement {
  if (!lens) {
    return (
      <p className="text-text-theme-secondary text-sm">
        Nothing is known about this system.
      </p>
    );
  }
  const value = (text: string, testId: string): React.ReactElement => (
    <span className="capitalize" data-testid={testId}>
      {text}
    </span>
  );

  return (
    <div className="space-y-3 text-sm">
      <p
        className="text-text-theme-primary text-card"
        data-testid="starmap-selected-system"
      >
        {isCurrentSystem ? (
          <span data-testid="starmap-current-system">{lens.systemName}</span>
        ) : (
          lens.systemName
        )}
      </p>
      <CampaignFactList
        className={PHONE_COLUMNS}
        facts={[
          {
            label: 'Faction',
            value: value(lens.faction, 'starmap-lens-faction'),
          },
          { label: 'Risk', value: value(lens.riskLevel, 'starmap-lens-risk') },
          {
            label: 'Market',
            value: value(lens.marketQuality, 'starmap-lens-market'),
          },
          {
            label: 'Contracts',
            value: value(String(lens.contractCount), 'starmap-lens-contracts'),
          },
          ...(lens.abandonedSince === undefined
            ? []
            : [{ label: 'Abandoned Since', value: lens.abandonedSince }]),
        ]}
      />
      <div>
        <h3 className="text-text-theme-secondary mb-1 text-xs font-semibold uppercase">
          Planet
        </h3>
        <CampaignFactList
          facts={lens.planet.map(({ label, text, unpublished }) => ({
            label,
            value: (
              <>
                {text}
                {unpublished && DAGGER}
              </>
            ),
          }))}
        />
      </div>
      {lens.planet.some(({ unpublished }) => unpublished) && (
        <p className="text-text-theme-secondary text-xs">
          <span aria-hidden="true">†</span> No book gives this value; it is
          MegaMek&apos;s own.
        </p>
      )}
      <p className="text-text-theme-secondary text-xs">
        {isCurrentSystem
          ? ''
          : lens.jumpsRequired === undefined
            ? 'No JumpShip can get there. '
            : lens.jumpsRequired === 1
              ? 'Single-jump reachable. '
              : `${lens.jumpsRequired} jump route. `}
        {lens.nearestDeadlineDate
          ? `Nearest deadline ${formatDate(lens.nearestDeadlineDate)}.`
          : 'No local deadline pressure.'}
      </p>
    </div>
  );
}

function formatDate(value: string | undefined): string {
  return value ? formatCampaignDate(new Date(value)) : '--';
}

export function formatArrivalDate(
  preview: IStarmapTravelPreview | null,
): string {
  return formatDate(preview?.arrivalDate);
}

function formatDays(hours: number): string {
  return (hours / 24).toFixed(1);
}

function formatDistance(value: number): string {
  return value.toFixed(1);
}

export function formatTravelReason(reason: string | undefined): string {
  if (!reason) return 'Travel is not available for this destination.';
  const separator = reason.indexOf(':');
  return separator >= 0 ? reason.slice(separator + 1).trim() : reason;
}
