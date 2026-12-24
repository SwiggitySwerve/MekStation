/**
 * How the planet a campaign is on changes the roll to find a part. Follows
 * MekHQ e7adc2c6f Planet.java:878-958 and the bonuses in
 * CampaignOptions.java:120-136. The ratings are the planet's own on the
 * campaign's date; one nobody has rated takes MekHQ's default.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IPlanetaryRatings,
  PlanetaryRating,
  TechRating,
} from '@/types/starmap/StarSystem';

import { starMap } from '@/lib/starmap/starMap';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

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

/** PENALTY_CLAN_PARTS_FROM_IS, CampaignOption.java:284. */
const CLAN_PART_PENALTY = 4;

/** No roll of two dice reaches this. */
const IMPOSSIBLE = 99;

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
 * Everything that changes the roll to find `partId` for this campaign. Off
 * unless the campaign turns it on, as in MekHQ (USE_PLANETARY_ACQUISITION);
 * when it is on this needs the star map (loadStarMap).
 */
export function acquisitionModifiers(
  {
    options,
    currentDate,
    currentSystemId,
  }: Pick<ICampaign, 'currentDate' | 'currentSystemId' | 'options'>,
  partId: string,
): readonly IAcquisitionModifier[] {
  if (!options.planetAffectsParts) return [];
  const systemId = currentSystemId ?? 'terra';
  const planet = getPlanetaryModifiers(
    starMap().planetOn(systemId, currentDate).ratings ?? DEFAULT_RATINGS,
  );
  const isClanPart = getEquipmentEntry(partId)
    ?.techBase?.toLowerCase()
    .includes('clan');
  if (!options.clanPartsPenalty || !isClanPart) return planet;
  const onClanPlanet = starMap().findSystem(systemId, currentDate)?.isClan;
  return onClanPlanet
    ? planet
    : [...planet, { name: 'Clan Part', value: CLAN_PART_PENALTY }];
}
