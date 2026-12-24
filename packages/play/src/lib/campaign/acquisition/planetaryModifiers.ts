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
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  PLANET_RATINGS,
  type PlanetRatingId,
} from '@/types/campaign/options/planetRatings';

import type { IAcquisitionModifier } from './acquisitionRoll';

/** The campaign's number for a rating, or MekHQ's where it has none. */
function ratingModifier(options: ICampaignOptions, id: PlanetRatingId): number {
  return (
    options[`partSearch${id}`] ??
    PLANET_RATINGS.find((one) => one.id === id)?.adds ??
    0
  );
}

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

export function getPlanetaryModifiers(
  { tech, industry, output }: IPlanetaryRatings,
  options: ICampaignOptions,
): readonly IAcquisitionModifier[] {
  if (tech === 'Regressed' || industry === 'F' || output === 'F')
    return [{ name: 'Planet Without Industry', value: IMPOSSIBLE }];
  return [
    {
      name: 'Planet Technology',
      value: ratingModifier(options, `Tech${tech}`),
    },
    {
      name: 'Planet Industry',
      value: ratingModifier(options, `Industry${industry}`),
    },
    {
      name: 'Planet Output',
      value: ratingModifier(options, `Output${output}`),
    },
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
 * What the planet of `systemId` adds to the roll: whether its people trade
 * with this force at all, its ratings, and what a Clan part costs on a planet
 * no Clan holds (Planet.java:887-958). MekHQ lets a force's own faction trade
 * anyway; only a Clan force can be told apart here, by its campaign type.
 */
function planetModifiers(
  {
    options,
    currentDate,
    campaignType,
  }: Pick<ICampaign, 'campaignType' | 'currentDate' | 'options'>,
  tech: PriceTech,
  systemId: string,
): readonly IAcquisitionModifier[] {
  const clanHeld = !!starMap().findSystem(systemId, currentDate)?.isClan;
  // Planet.java:907-909,923-926.
  const crossover =
    campaignType === CampaignType.CLAN
      ? !clanHeld
      : starMap().isClanOnly(systemId, currentDate);
  if (options.noClanTradeWithOthers && crossover)
    return [{ name: 'Clans And Inner Sphere Do Not Trade', value: IMPOSSIBLE }];
  const found = getPlanetaryModifiers(
    starMap().planetOn(systemId, currentDate).ratings ?? DEFAULT_RATINGS,
    options,
  );
  if (!options.clanPartsPenalty || tech !== 'clan' || clanHeld) return found;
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

/**
 * Everything that changes the roll to find `partId` for this campaign on the
 * planet it is on; pass another `currentSystemId` to ask about another planet.
 * The planet's part is off unless the campaign turns it on, as in MekHQ
 * (USE_PLANETARY_ACQUISITION); when it is on this needs the star map
 * (loadStarMap).
 */
export function acquisitionModifiers(
  campaign: Pick<
    ICampaign,
    'campaignType' | 'currentDate' | 'currentSystemId' | 'options'
  >,
  partId: string,
): readonly IAcquisitionModifier[] {
  const tech = partPriceTech(partId);
  const ordered = technologyModifiers(campaign.options, tech);
  if (!campaign.options.planetAffectsParts) return ordered;
  return [
    ...ordered,
    ...planetModifiers(campaign, tech, campaign.currentSystemId ?? 'terra'),
  ];
}
