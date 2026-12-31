/**
 * What a world would mean for the company, said before it travels there: only
 * the parts whose campaign option is on, and nothing where neither applies.
 */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPlanetFacts } from '@/types/starmap/StarSystem';

import { Notice } from '@/components/ui';
import { planetModifiers } from '@/lib/campaign/maintenance/planetWork';
import { recruitsAreRare } from '@/lib/campaign/markets/recruitShare';
import { starMap } from '@/lib/starmap/starMap';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

/** How much longer repairs take there, under a roof and in the open. */
function repairWarning(facts: IPlanetFacts): string | undefined {
  const roofed = planetModifiers(facts, false).timeFactor;
  const open = planetModifiers(facts, true).timeFactor;
  if (open === 1) return undefined;
  if (roofed === 1)
    return `Repairs in the open take ${open} times as long here.`;
  if (roofed === open) return `Repairs here take ${open} times as long.`;
  return `Repairs here take ${roofed} times as long, in the open ${open} times.`;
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
  const isHiringLimited =
    !!options.populationLimitsRecruits &&
    (options.personnelMarketStyle ?? PersonnelMarketStyle.DISABLED) !==
      PersonnelMarketStyle.DISABLED;
  const lines = [
    options.planetAffectsRepairs
      ? repairWarning(map.planetOn(systemId, currentDate))
      : undefined,
    isHiringLimited &&
    system &&
    recruitsAreRare(system.population ?? 0, currentDate)
      ? 'Few people live here, so applicants are rare.'
      : undefined,
  ].filter((line) => line !== undefined);
  return (
    <Notice tone="warning" className="mb-3" data-testid="planet-travel-warning">
      {lines.length > 0 && lines.map((line) => <p key={line}>{line}</p>)}
    </Notice>
  );
}
