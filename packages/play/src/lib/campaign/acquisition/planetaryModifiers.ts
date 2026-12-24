/**
 * How the planet a campaign is on changes the roll to find a part. Follows
 * MekHQ e7adc2c6f Planet.java:878-958 and the bonuses in
 * CampaignOptions.java:120-136. The ratings are the planet's own on the
 * campaign's date; one nobody has rated takes MekHQ's default.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { PriceTech } from '@/types/campaign/options/priceGroups';
import type {
  IPlanetaryRatings,
  PlanetaryRating,
  TechRating,
} from '@/types/starmap/StarSystem';

import { partPriceTech } from '@/lib/finances/equipmentPrice';
import { starMap } from '@/lib/starmap/starMap';

import type { IAcquisitionModifier } from './acquisitionRoll';

const TECH_MODIFIER: Readonly<Record<TechRating, number>> = {
  Advanced: -2,
  A: -1,
  B: 0,
  C: 1,
  D: 2,
  F: 8,
  Regressed: 16,
};

const OUTPUT_MODIFIER: Readonly<Record<PlanetaryRating, number>> = {
  A: -1,
  B: 0,
  C: 1,
  D: 2,
  F: 8,
};

/**
 * For a planet nobody has rated. SocioIndustrialData.java:77-84, from Campaign
 * Operations p. 126.
 */
export const DEFAULT_RATINGS: IPlanetaryRatings = {
  tech: 'C',
  industry: 'D',
  output: 'C',
};

/**
 * PENALTY_CLAN_PARTS_FROM_IS, CampaignOption.java:284; also what a campaign
 * saved without the number keeps.
 */
const CLAN_PART_PENALTY = 4;

/** No roll of two dice reaches this. */
export const IMPOSSIBLE = 99;

/** Industry changes nothing until it is so low that there is none. */
export function getPlanetaryModifiers(
  ratings: IPlanetaryRatings,
): readonly IAcquisitionModifier[] {
  if (
    ratings.tech === 'Regressed' ||
    ratings.industry === 'F' ||
    ratings.output === 'F'
  )
    return [{ name: 'Planet Without Industry', value: IMPOSSIBLE }];
  return [
    { name: 'Planet Technology', value: TECH_MODIFIER[ratings.tech] },
    { name: 'Planet Output', value: OUTPUT_MODIFIER[ratings.output] },
  ];
}

/**
 * CLAN_ and IS_ACQUISITION_PENALTY, parts/missing/MissingPart.java:375-386: a
 * part both sides make takes the smaller of the two.
 */
function technologyModifiers(
  options: ICampaignOptions,
  tech: PriceTech,
): readonly IAcquisitionModifier[] {
  const clan = options.clanAcquisitionPenalty ?? 0;
  const innerSphere = options.innerSphereAcquisitionPenalty ?? 0;
  const [name, value] =
    tech === 'clan'
      ? ['Clan Technology', clan]
      : tech === 'innerSphere'
        ? ['Inner Sphere Technology', innerSphere]
        : ['Technology Limit', Math.min(clan, innerSphere)];
  return value > 0 ? [{ name, value }] : [];
}

/**
 * Everything that changes the roll to find `partId` for this campaign. The
 * planet's part is off unless the campaign turns it on, as in MekHQ
 * (USE_PLANETARY_ACQUISITION); when it is on this needs the star map
 * (loadStarMap). Clan parts on a planet no Clan holds are impossible or
 * penalized, Planet.java:925-936.
 */
export function acquisitionModifiers(
  {
    options,
    currentDate,
    currentSystemId,
  }: Pick<ICampaign, 'currentDate' | 'currentSystemId' | 'options'>,
  partId: string,
): readonly IAcquisitionModifier[] {
  const tech = partPriceTech(partId);
  const ordered = technologyModifiers(options, tech);
  if (!options.planetAffectsParts) return ordered;
  const systemId = currentSystemId ?? 'terra';
  const found = [
    ...ordered,
    ...getPlanetaryModifiers(
      starMap().planetOn(systemId, currentDate).ratings ?? DEFAULT_RATINGS,
    ),
  ];
  if (
    !options.clanPartsPenalty ||
    tech !== 'clan' ||
    starMap().findSystem(systemId, currentDate)?.isClan
  )
    return found;
  return [
    ...found,
    options.noClanPartsFromInnerSphere
      ? { name: 'No Clan Parts On This Planet', value: IMPOSSIBLE }
      : {
          name: 'Clan Part',
          value: options.clanPartsFromInnerSpherePenalty ?? CLAN_PART_PENALTY,
        },
  ];
}
