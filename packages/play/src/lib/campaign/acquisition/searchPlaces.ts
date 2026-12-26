/**
 * Where the search for a part goes and what changes the roll there. The day's
 * search and the order screen both ask here.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import type { IAcquisitionModifier } from './acquisitionRoll';

import { selectActiveContracts } from '../campaignCommandSelectors';
import { GRAY_MONDAY } from '../events/grayMonday';
import { isOutOfUse, isUnobtainable } from './partTechnology';
import { acquisitionModifiers, IMPOSSIBLE } from './planetaryModifiers';
import { supplyPlanets, type ISupplyPlanet } from './supplyPlanets';

/** Availability X, or out of use this year (MekHQ Campaign.java:4860-4864). */
const isExtinct = (
  campaign: ICampaign,
  { partId, ratedAs = partId, availability }: IAcquisitionRequest,
  date: Date,
): boolean =>
  isUnobtainable(campaign, ratedAs, availability, date.getUTCFullYear()) ||
  isOutOfUse(campaign, ratedAs, date.getUTCFullYear());

/** The campaign's options bar a new order for the part on this day. */
const isBarredAsExtinct = (
  campaign: ICampaign,
  request: IAcquisitionRequest,
  date: Date,
): boolean =>
  Boolean(campaign.options.noExtinctParts) &&
  isExtinct(campaign, request, date);

/** The request as it is ordered today: it keeps whether its part is barred. */
export const asOrdered = (
  campaign: ICampaign,
  request: IAcquisitionRequest,
  date = campaign.currentDate,
): IAcquisitionRequest =>
  isBarredAsExtinct(campaign, request, date)
    ? { ...request, barredWhenOrdered: true }
    : request;

/** GrayMonday.java:207-211: the twelve months after the day it begins. */
function isGrayMonday(date: Date): boolean {
  const { year, month, day } = GRAY_MONDAY.START;
  return (
    date.getTime() > Date.UTC(year, month - 1, day) &&
    date.getTime() < Date.UTC(year + 1, month - 1, day)
  );
}

/** ChaosObjectiveType.java:55-71, by ContractObjectiveType.java:44-119. */
const CONTRACT_PART_MODIFIERS: Readonly<Record<AtBContractType, number>> = {
  [AtBContractType.GARRISON_DUTY]: -1,
  [AtBContractType.CADRE_DUTY]: 0,
  [AtBContractType.SECURITY_DUTY]: -1,
  [AtBContractType.RIOT_DUTY]: -1,
  [AtBContractType.RETAINER]: -1,
  [AtBContractType.DIVERSIONARY_RAID]: 2,
  [AtBContractType.OBJECTIVE_RAID]: 2,
  [AtBContractType.RECON_RAID]: 2,
  [AtBContractType.EXTRACTION_RAID]: 2,
  [AtBContractType.ASSASSINATION]: 3,
  [AtBContractType.OBSERVATION_RAID]: 2,
  [AtBContractType.GUERRILLA_WARFARE]: 3,
  [AtBContractType.ESPIONAGE]: 1,
  [AtBContractType.SABOTAGE]: 1,
  [AtBContractType.TERRORISM]: 1,
  [AtBContractType.PLANETARY_ASSAULT]: 2,
  [AtBContractType.RELIEF_DUTY]: 2,
  [AtBContractType.PIRATE_HUNTING]: 1,
  [AtBContractType.MOLE_HUNTING]: 1,
};

/**
 * The lowest number among the running contracts, 0 without one
 * (Campaign.java:4915-4927). An old-style contract has no type and is skipped.
 */
function contractPartModifier(campaign: ICampaign): number {
  const found = selectActiveContracts(campaign).flatMap(({ atbContractType }) =>
    atbContractType ? [CONTRACT_PART_MODIFIERS[atbContractType]] : [],
  );
  return found.length ? Math.min(...found) : 0;
}

/** What changes the roll on every planet alike (Campaign.java:4861-4913). */
function campaignModifiers(
  campaign: ICampaign,
  request: IAcquisitionRequest,
  date: Date,
): readonly IAcquisitionModifier[] {
  const { simulateGrayMonday } = campaign.options;
  const contract = campaign.options.restrictPartsByMission
    ? contractPartModifier(campaign)
    : 0;
  return [
    ...(contract ? [{ name: 'Running Contract', value: contract }] : []),
    ...(request.barredWhenOrdered && isBarredAsExtinct(campaign, request, date)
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

/**
 * Whether a planet is named and sends by its own distance: once the campaign
 * searches by jumps. An older save keeps its delivery rule and report.
 */
export const sendsByDistance = (
  options: ICampaign['options'],
  place: ISupplyPlanet,
): boolean => place.jumps > 0 || options.partSearchJumps !== undefined;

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
