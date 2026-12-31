import Link from 'next/link';
import React from 'react';

import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { plural } from '@/utils/formatting/plural';

/**
 * The line beside Generate Mission: how many units go, or what is missing.
 * Without a deployable unit it names the first one that only needs a pilot and
 * can get one from the roster, or else the first one to hire for.
 */
export function missionReason(
  {
    canLaunch,
    loading,
    selectedUnits,
    units,
    unresolvedBlockers,
  }: Pick<
    IMissionReadinessProjection,
    'canLaunch' | 'loading' | 'selectedUnits' | 'units' | 'unresolvedBlockers'
  >,
  canAssign: (unit: IRosterUnitProjection) => boolean = () => true,
): string {
  if (loading && !unresolvedBlockers.length) return 'Checking readiness…';
  if (canLaunch) return `${plural(selectedUnits.length, 'unit')} will deploy.`;
  const other = unresolvedBlockers.find(
    ({ code }) => code !== 'roster_minimum',
  );
  if (other) return other.message;
  if (units.length === 0) return 'A mission needs a unit.';
  const pilotless = units
    .filter(({ reasons }) => {
      const blockers = reasons.filter(({ severity }) => severity === 'blocker');
      return blockers.length === 1 && blockers[0].code === 'pilot_unassigned';
    })
    .map(({ unit }) => unit);
  const assignable = pilotless.find(canAssign);
  if (assignable) return `Assign a pilot to ${assignable.unitName}.`;
  return pilotless.length > 0
    ? `Hire a pilot for ${pilotless[0].unitName}.`
    : 'No unit can deploy. The roster says why.';
}

/** The line itself. Only its words, not the link, describe the button. */
export function MissionReason({
  id,
  words,
  unitMarketHref,
}: {
  readonly id: string;
  readonly words: string;
  readonly unitMarketHref?: string;
}): React.ReactElement {
  return (
    <p
      className="flex flex-wrap items-center gap-x-3 sm:justify-end"
      data-testid="campaign-operations-readiness-summary"
    >
      <span id={id}>{words}</span>
      {unitMarketHref && (
        <Link
          prefetch={false}
          href={unitMarketHref}
          className={`${CONTROL_HEIGHT} rounded-control focus-visible:ring-accent inline-flex items-center text-sky-400 hover:text-sky-200 focus-visible:ring-2 focus-visible:outline-none`}
        >
          Unit Market
        </Link>
      )}
    </p>
  );
}
