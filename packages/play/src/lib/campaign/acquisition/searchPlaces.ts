/**
 * Where the search for a part goes and what changes the roll there. The day's
 * search and the order screen both ask here.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import type { IAcquisitionModifier } from './acquisitionRoll';

import { GRAY_MONDAY } from '../events/grayMonday';
import { partIdFor } from '../partIdentity';
import { acquisitionModifiers, IMPOSSIBLE } from './planetaryModifiers';
import { supplyPlanets, type ISupplyPlanet } from './supplyPlanets';

interface IYears {
  readonly extinct?: number;
  readonly back?: number;
}

let extinctions: ReadonlyMap<string, IYears> | undefined;

/** The extinction and reintroduction year the catalog files give each part. */
function extinctionYears(partId: string): IYears | undefined {
  extinctions ??= new Map(
    [
      ...WEAPON_CATALOG_FILES,
      ...ELECTRONICS_CATALOG_FILES,
      ...MISCELLANEOUS_CATALOG_FILES,
    ].flatMap(({ items = [] }) =>
      items.flatMap(({ id, extinctionYear, reintroductionYear }) =>
        typeof id === 'string' && typeof extinctionYear === 'number'
          ? [
              [
                id,
                {
                  extinct: extinctionYear,
                  back:
                    typeof reintroductionYear === 'number'
                      ? reintroductionYear
                      : undefined,
                },
              ] as const,
            ]
          : [],
      ),
    ),
  );
  return extinctions.get(partId);
}

/**
 * Availability X, or a year after the part went out of production and before it
 * came back (MegaMek interfaces/ITechnology.java:225-234; ComStar never lost
 * what was later recovered). The catalog's years are the Inner Sphere's, so a
 * Clan campaign is held to them for Clan parts only.
 */
function isExtinct(
  { campaignType, factionId }: ICampaign,
  { partId, availability }: IAcquisitionRequest,
  date: Date,
): boolean {
  if (availability === AvailabilityRating.X) return true;
  const part = getEquipmentEntry(partIdFor(partId));
  const years = part && extinctionYears(part.id);
  if (!years?.extinct) return false;
  if (campaignType === CampaignType.CLAN && part?.techBase !== 'CLAN')
    return false;
  if (factionId === 'comstar' && years.back !== undefined) return false;
  const year = date.getUTCFullYear();
  return (
    years.extinct < year && (years.back === undefined || year < years.back)
  );
}

/** GrayMonday.java:207-211: the twelve months after the day it begins. */
function isGrayMonday(date: Date): boolean {
  const { year, month, day } = GRAY_MONDAY.START;
  return (
    date.getTime() > Date.UTC(year, month - 1, day) &&
    date.getTime() < Date.UTC(year + 1, month - 1, day)
  );
}

/** What changes the roll on every planet alike (Campaign.java:4861-4913). */
function campaignModifiers(
  campaign: ICampaign,
  request: IAcquisitionRequest,
  date: Date,
): readonly IAcquisitionModifier[] {
  const { noExtinctParts, simulateGrayMonday } = campaign.options;
  return [
    ...(noExtinctParts && isExtinct(campaign, request, date)
      ? [{ name: 'Extinct', value: IMPOSSIBLE }]
      : []),
    ...(simulateGrayMonday && isGrayMonday(date)
      ? [{ name: 'Gray Monday', value: 4 }]
      : []),
  ];
}

/**
 * The planets to search, nearest first; one unnamed place when planets do not
 * count.
 */
export const searchPlaces = (
  campaign: ICampaign,
): readonly (ISupplyPlanet | undefined)[] =>
  campaign.options.planetAffectsParts ? supplyPlanets(campaign) : [undefined];

/** Everything that changes the roll for `request` at this place. */
export const searchModifiers = (
  campaign: ICampaign,
  place: ISupplyPlanet | undefined,
  request: IAcquisitionRequest,
  date: Date,
): readonly IAcquisitionModifier[] => [
  ...(place
    ? place.modifiers(request.partId)
    : acquisitionModifiers(campaign, request.partId)),
  ...campaignModifiers(campaign, request, date),
];
