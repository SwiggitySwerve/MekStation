/** What a journey costs and what waits at its end, beside the star map. */
import React, { useState } from 'react';

import type { IPlanetFactLine } from '@/lib/starmap/planetFactLines';
import type { IStarmapSystemLens } from '@/lib/starmap/starmapTravelLenses';
import type { IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { Button, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { plural } from '@/utils/formatting/plural';

/** Stops shown before the last, and the longest route that shows them all. */
const FIRST_STOPS = 3;
const SHORT_ROUTE = 5;

/**
 * The stops of a journey under their total. A long route shows its first three
 * and its last until the player asks for all of them; a phone shows none until
 * then.
 */
function RouteStops({
  legs,
  distanceLy,
}: {
  readonly legs: IStarmapTravelPreview['routeLegs'];
  readonly distanceLy: number;
}): React.ReactElement {
  const destination = legs.at(-1)?.toLabel;
  // Kept by destination, so another journey starts short again.
  const [openFor, setOpenFor] = useState<string>();
  const isOpen = openFor === destination;
  const isLong = legs.length > SHORT_ROUTE;
  const shown =
    isLong && !isOpen
      ? [...legs.slice(0, FIRST_STOPS), ...legs.slice(-1)]
      : legs;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <h3 className="text-text-theme-secondary text-xs font-semibold uppercase">
        Route: {formatDistance(distanceLy)} Light-Years
      </h3>
      {!isOpen && (
        <Button
          variant="secondary"
          className={isLong ? 'sm:order-last sm:mt-2' : 'sm:hidden'}
          onClick={() => setOpenFor(destination)}
        >
          {legs.length === 1 ? 'Show 1 Jump' : `Show All ${legs.length} Jumps`}
        </Button>
      )}
      <ol
        className={`text-text-theme-primary mt-1 flex w-full flex-wrap gap-x-4 gap-y-1 tabular-nums ${
          isOpen ? '' : 'max-sm:hidden'
        }`}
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
    </div>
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
        <RouteStops legs={preview.routeLegs} distanceLy={preview.distanceLy} />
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
 * On a phone the short facts of the system stand two to a row, so that Approve
 * Travel sits higher. The faction, the people and the year can be too long.
 */
const PHONE_COLUMNS =
  'max-sm:grid-cols-2 max-sm:[&>div:first-child]:col-span-2 max-sm:[&>div:nth-child(n+6)]:col-span-2';

const factRow = ({ label, text, unpublished }: IPlanetFactLine) => ({
  label,
  value: (
    <>
      {text}
      {unpublished && DAGGER}
    </>
  ),
});

/** What waits in the selected system, and how far it is. */
export function StarmapLensDetails({
  lens,
  isCurrentSystem,
}: {
  readonly lens: IStarmapSystemLens | undefined;
  readonly isCurrentSystem: boolean;
}): React.ReactElement {
  const [isPlanetOpen, setIsPlanetOpen] = useState(false);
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
            // A journey can end after the owner has changed.
            label: isCurrentSystem ? 'Faction' : 'Current Faction',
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
          factRow(lens.hpg),
          {
            label: 'People',
            value: <span data-testid="starmap-lens-people">{lens.people}</span>,
          },
          ...(lens.abandonedSince === undefined
            ? []
            : [{ label: 'Abandoned Since', value: lens.abandonedSince }]),
        ]}
      />
      <div>
        <h3 className="text-text-theme-secondary mb-1 text-xs font-semibold uppercase max-sm:hidden">
          Planet
        </h3>
        {/* A phone folds the planet, so that Approve Travel comes sooner. */}
        <Button
          variant="secondary"
          className="sm:hidden"
          aria-expanded={isPlanetOpen}
          rightIcon={
            <AppIcon
              name={isPlanetOpen ? 'chevron-up' : 'chevron-down'}
              size="inline"
            />
          }
          onClick={() => setIsPlanetOpen((open) => !open)}
        >
          Planet
        </Button>
        <div
          className={`space-y-3 max-sm:mt-2 ${isPlanetOpen ? '' : 'max-sm:hidden'}`}
        >
          <CampaignFactList facts={lens.planet.map(factRow)} />
        </div>
      </div>
      {[lens.hpg, ...lens.planet].some(({ unpublished }) => unpublished) && (
        <p
          className={`text-text-theme-secondary text-xs ${isPlanetOpen || lens.hpg.unpublished ? '' : 'max-sm:hidden'}`}
        >
          <span aria-hidden="true">†</span> Not from a published book.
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
