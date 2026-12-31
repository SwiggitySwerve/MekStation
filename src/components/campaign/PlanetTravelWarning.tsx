/**
 * What a world would mean for the company, said before it travels there: only
 * the parts whose campaign option is on, and nothing where neither applies.
 * Where population limits applicants it always says which way, as a plain line
 * where they are not rare and in the warning where they are.
 */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPlanetFacts } from '@/types/starmap/StarSystem';

import { Notice } from '@/components/ui';
import { planetModifiers } from '@/lib/campaign/maintenance/planetWork';
import { isPersonnelMarketEnabled } from '@/lib/campaign/markets/personnelMarket';
import {
  recruitsAreRare,
  uncountedRecruitsLine,
} from '@/lib/campaign/markets/recruitShare';
import { starMap } from '@/lib/starmap/starMap';

/**
 * How much longer repairs take there, under a roof and in the open. Work is in
 * the open only on raid and guerrilla contracts, where no bay is for rent.
 */
function repairWarning(facts: IPlanetFacts): string | undefined {
  const roofed = planetModifiers(facts, false).timeFactor;
  const open = planetModifiers(facts, true).timeFactor;
  if (open === 1) return undefined;
  const contracts = 'on raids and guerrilla contracts';
  if (roofed === 1)
    return `Repairs here take ${open} times as long ${contracts}.`;
  if (roofed === open) return `Repairs here take ${open} times as long.`;
  return `Repairs here take ${roofed} times as long, ${open} times ${contracts}.`;
}

/** Needs the loaded star map. */
export function PlanetTravelWarning({
  campaign,
  systemId,
}: {
  readonly campaign: ICampaign;
  readonly systemId: string;
}): React.ReactElement | null {
  const { options, currentDate } = campaign;
  const map = starMap();
  const system = map.findSystem(systemId, currentDate);
  // Applicants come from the whole system.
  const population = map.systemPopulationOn(systemId, currentDate);
  const isHiringLimited =
    !!options.populationLimitsRecruits && isPersonnelMarketEnabled(campaign);
  const isRare = recruitsAreRare(population ?? 0, currentDate);
  const lines = [
    options.planetAffectsRepairs
      ? repairWarning(map.planetOn(systemId, currentDate))
      : undefined,
    isHiringLimited && system && isRare
      ? (uncountedRecruitsLine({ ...system, population }) ??
        'Few people live here, so applicants are rare.')
      : undefined,
  ].filter((line) => line !== undefined);
  return (
    <>
      {isHiringLimited && system && !isRare && (
        <p
          className="text-text-theme-secondary mb-3 text-sm"
          data-testid="planet-recruits"
        >
          Enough people live here, so applicants are not rare.
        </p>
      )}
      <Notice
        tone="warning"
        className="mb-3"
        data-testid="planet-travel-warning"
      >
        {lines.length > 0 && lines.map((line) => <p key={line}>{line}</p>)}
      </Notice>
    </>
  );
}
