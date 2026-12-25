/** The late units of a mission in its briefing. */
import React from 'react';

import type { IReinforcementChances } from '@/lib/campaign/encounter/missionArrivals';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';

import {
  arrivalWords,
  missesBattle,
} from '@/components/campaign/missionLaunchReadinessPanel';
import { ReadinessReasonText } from '@/components/campaign/ReadinessReasonText';
import { plural } from '@/utils/formatting/plural';

/** How the reinforcement roll can end; what cannot happen is left out. */
const chanceWords = ({
  onTime,
  late,
  caught,
  turnedBack,
}: IReinforcementChances): string =>
  [
    [onTime, 'On Time'] as const,
    [late, 'Late'] as const,
    [caught, 'Caught'] as const,
    [turnedBack, 'Turned Back'] as const,
  ]
    .filter(([share]) => share > 0)
    .map(([share, words]) => `${share}% ${words}`)
    .join(', ');

/** The chances of the forces still to roll: one line where they are equal. */
export function chanceFacts(
  forces: readonly {
    readonly name: string;
    readonly chances: IReinforcementChances;
  }[],
): readonly { readonly label: string; readonly value: string }[] {
  const facts = forces.map(({ name, chances }) => ({
    label: name,
    value: chanceWords(chances),
  }));
  return facts.every(({ value }) => value === facts[0].value)
    ? facts.slice(0, 1).map(({ value }) => ({ label: 'Reinforcements', value }))
    : facts;
}

/** What late units among the chosen mean for the battle. */
export function ArrivalNotes({
  arrivals,
}: {
  readonly arrivals: readonly ReturnType<ArrivalOf>[];
}): React.ReactElement | null {
  if (arrivals.every((arrival) => arrival === 'start')) return null;
  const missed = arrivals.filter(missesBattle).length;
  return (
    <>
      <p className="text-text-theme-secondary mt-3 text-sm">
        Units from outside the battle&apos;s force arrive later. The part of the
        enemy that answers them comes with them.
      </p>
      {arrivals.some(
        (arrival) => typeof arrival === 'object' && arrival.open,
      ) && (
        <p className="text-text-theme-secondary mt-2 text-sm">
          Each force from elsewhere rolls once, at the launch. A late one takes
          two or three times as long; one turned back does not come. One that is
          caught fights a battle of its own first.
        </p>
      )}
      {missed > 0 && (
        <p className="mt-2" data-testid="mission-missed-count">
          <ReadinessReasonText
            severity="warning"
            message={`${plural(missed, 'unit')} will arrive after the battle ends and not fight.`}
          />
        </p>
      )}
    </>
  );
}

/** How many of the chosen units arrive when, the late ones last. */
export function arrivalSummary(
  { selectedRosterUnitIds }: IMissionReadinessProjection,
  arrivalOf: ArrivalOf,
): string {
  const turnOf = (arrival: ReturnType<ArrivalOf>) =>
    typeof arrival === 'object' ? arrival.turn : arrival === 'start' ? 0 : 99;
  const counts = new Map<string, number>();
  for (const arrival of selectedRosterUnitIds
    .map(arrivalOf)
    .toSorted((a, b) => turnOf(a) - turnOf(b))) {
    const words = arrivalWords(arrival);
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return Array.from(counts, ([words, count]) => `${count} ${words}`).join(', ');
}
