/**
 * How the planet a campaign is on changes the roll to find a part. Follows
 * MekHQ e7adc2c6f Planet.java:878-958 and the bonuses in
 * CampaignOptions.java:120-136. The star map has no ratings yet, so every
 * system takes the ones MekHQ gives a planet nobody has rated.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { loadInnerSphereSeed } from '@/lib/starmap/loadInnerSphereSeed';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import type { IAcquisitionModifier } from './acquisitionRoll';

export type TechRating = 'Advanced' | 'A' | 'B' | 'C' | 'D' | 'F' | 'Regressed';
export type PlanetaryRating = 'A' | 'B' | 'C' | 'D' | 'F';

export interface IPlanetaryRatings {
  readonly tech: TechRating;
  readonly industry: PlanetaryRating;
  readonly output: PlanetaryRating;
}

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

/** SocioIndustrialData.java:77-84, from Campaign Operations p. 126. */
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
 * unless the campaign turns it on, as in MekHQ (USE_PLANETARY_ACQUISITION).
 */
export function acquisitionModifiers(
  { options, currentSystemId }: Pick<ICampaign, 'options' | 'currentSystemId'>,
  partId: string,
): readonly IAcquisitionModifier[] {
  if (!options.planetAffectsParts) return [];
  const planet = getPlanetaryModifiers(DEFAULT_RATINGS);
  const isClanPart = getEquipmentEntry(partId)
    ?.techBase?.toLowerCase()
    .includes('clan');
  if (!options.clanPartsPenalty || !isClanPart) return planet;
  const systemId = currentSystemId ?? 'terra';
  const onClanPlanet = loadInnerSphereSeed().systems.some(
    ({ id, faction }) => id === systemId && faction === 'Clan',
  );
  return onClanPlanet
    ? planet
    : [...planet, { name: 'Clan Part', value: CLAN_PART_PENALTY }];
}
