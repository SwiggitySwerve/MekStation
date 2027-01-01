/** What a player asks of a finished site. Not part of the climate. */
import type {
  ISiteProfile,
  MountainFlank,
} from '@/types/battlefield/SiteProfile';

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
 * between 0 and 1.
 */
export function withLevels(
  site: ISiteProfile,
  { woods, hills }: { readonly woods: SiteLevel; readonly hills: SiteLevel },
): ISiteProfile {
  return {
    ...site,
    vegetation: share(site.vegetation * WOODS[woods]),
    relief: share(site.relief + RELIEF_CHANGE[hills]),
  };
}

/** A mountain side with its mountain on this flank, or on either with the map. */
export function withMountainOn(
  { mountainOn: _old, ...site }: ISiteProfile,
  on: MountainFlank | 'either',
): ISiteProfile {
  return { ...site, ...(on !== 'either' && { mountainOn: on }) };
}
