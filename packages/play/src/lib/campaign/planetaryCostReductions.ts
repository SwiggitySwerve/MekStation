/**
 * Cheaper maintenance and refits on a planet with a hiring hall. MekHQ
 * e7adc2c6f finances/PlanetaryCostReductions.java:55-124. MekHQ also cuts its
 * fee for each repair by this; no repair fee exists here.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { isStarMapLoaded, starMap } from '@/lib/starmap/starMap';
import { HiringHallLevel } from '@/types/starmap/StarSystem';

import { selectActiveContracts } from './campaignCommandSelectors';

/** The share of a price still paid (HiringHallLevel.java:48-52). */
const SHARE: Readonly<Record<HiringHallLevel, number>> = {
  [HiringHallLevel.NONE]: 1,
  [HiringHallLevel.QUESTIONABLE]: 1,
  [HiringHallLevel.MINOR]: 0.75,
  [HiringHallLevel.STANDARD]: 0.5,
  [HiringHallLevel.GREAT]: 0.5,
};

/**
 * What a refit or maintenance costs on `date`, as a share of its price
 * elsewhere. It is 1 with the option off, during a journey, and while the star
 * map is not loaded (loadStarMap). Under contract only refits can be cheaper,
 * and only when the campaign says so.
 */
export function planetaryCostShare(
  campaign: ICampaign,
  cost: 'refit' | 'maintenance',
  date: Date = campaign.currentDate,
): number {
  const { options, arrivesOn } = campaign;
  if (!options.usePlanetaryCostReductions) return 1;
  const upkeep = cost === 'maintenance';
  if (upkeep && !options.planetaryCostReductionsForMaintenance) return 1;
  if (
    (upkeep || !options.planetaryCostReductionsOnContract) &&
    selectActiveContracts(campaign).length > 0
  )
    return 1;
  if (isInTransit(arrivesOn, date)) return 1;
  if (!isStarMapLoaded()) return 1;
  return SHARE[
    starMap().hiringHallOn(campaign.currentSystemId ?? 'terra', date)
  ];
}
