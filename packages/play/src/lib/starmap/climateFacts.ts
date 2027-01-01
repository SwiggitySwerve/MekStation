import type { IClimateFacts } from '@/types/battlefield/SiteOptions';

import { starMap } from './starMap';

/**
 * The facts of the main planet of system `id` on `date`, with the system's
 * population. A fact nobody recorded is absent. Needs the loaded star map.
 */
export function climateFactsOf(id: string, date: Date): IClimateFacts {
  const map = starMap();
  const {
    gravity,
    pressure,
    taint,
    airUnrecorded,
    celsius,
    water,
    life,
    kind,
    ratings,
    farming,
    unpublished,
  } = map.planetOn(id, date);
  const population = map.findSystem(id, date)?.population;
  return {
    id,
    ...(gravity !== undefined && { gravity }),
    ...(pressure && { pressure }),
    ...(taint && { taint }),
    ...(airUnrecorded && { airUnrecorded }),
    ...(celsius !== undefined && { celsius }),
    ...(water !== undefined && { water }),
    ...(life && { life }),
    ...(kind && { kind }),
    ...(population !== undefined && { population }),
    ...(ratings && { industry: ratings.industry }),
    ...(farming && { farming }),
    ...(unpublished && { unpublished }),
  };
}
