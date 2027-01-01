/** What a player asks of a finished site. Not part of the climate. */
import type { ISiteLevels } from '@/types/battlefield/MapChoice';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { canyonRunsOn, isClimb } from './pairs';

export const SITE_LEVELS = ['less', 'usual', 'more'] as const;
export type SiteLevel = (typeof SITE_LEVELS)[number];

const WOODS: Record<SiteLevel, number> = { less: 0.5, usual: 1, more: 1.6 };
const RELIEF_CHANGE: Record<SiteLevel, number> = {
  less: -0.2,
  usual: 0,
  more: 0.2,
};

const share = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * A finished site with fewer or more woods and hills: woods halve or multiply
 * the vegetation by 1.6, hills take 0.2 from the relief or add it, both kept
 * between 0 and 1. A mountain side has its mountain on the flank asked for, or
 * without one on either, drawn with the map. A canyon on a rectangle has the
 * direction and the floor asked for; what is usual on a board of its size is not
 * told, so a map has one code. The same holds of a mountain climb with its top
 * in the north, high and with a road.
 */
export function withLevels(
  site: ISiteProfile,
  levels: ISiteLevels,
  size?: IBoardSize,
): ISiteProfile {
  const { woods, hills, mountainOn, canyonRuns, canyonFloor } = levels;
  const { high, climbHeight, climbRoad } = levels;
  const climb = isClimb(site);
  const gorge = site.landform === 'canyon' && size?.halfWidth !== undefined;
  return {
    ...site,
    vegetation: share(site.vegetation * WOODS[woods]),
    relief: share(site.relief + RELIEF_CHANGE[hills]),
    ...(site.landform === 'mountain_side' && mountainOn && { mountainOn }),
    ...(gorge &&
      canyonRuns &&
      canyonRuns !== canyonRunsOn(size) && { canyonRuns }),
    ...(gorge && canyonFloor === 'wide' && { canyonFloor }),
    ...(climb && high === 'south' && { high }),
    ...(climb && climbHeight === 'low' && { climbHeight }),
    ...(climb && climbRoad === 'off' && { climbRoad }),
  };
}
