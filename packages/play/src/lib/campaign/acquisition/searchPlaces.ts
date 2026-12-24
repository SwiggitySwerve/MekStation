/**
 * Where the search for a part goes and what changes the roll there. The day's
 * search and the order screen both ask here.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import type { IAcquisitionModifier } from './acquisitionRoll';

import { GRAY_MONDAY } from '../events/grayMonday';
import { isOutOfUse, isUnobtainable } from './partTechnology';
import { acquisitionModifiers, IMPOSSIBLE } from './planetaryModifiers';
import { supplyPlanets, type ISupplyPlanet } from './supplyPlanets';

/** Availability X, or out of use this year (MekHQ Campaign.java:4860-4864). */
const isExtinct = (
  campaign: ICampaign,
  { partId, availability }: IAcquisitionRequest,
  date: Date,
): boolean =>
  isUnobtainable(campaign, partId, availability, date.getUTCFullYear()) ||
  isOutOfUse(campaign, partId, date.getUTCFullYear());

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
