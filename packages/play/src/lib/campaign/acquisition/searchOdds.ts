/** What the order screen says about the search for a part before it is made. */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { acquisitionTarget } from './acquisitionRoll';
import { noSearcherAdvice, partSearchers } from './partSearchers';
import { searchModifiers, searchPlaces } from './searchPlaces';

export interface ISearchOdds {
  /** What two dice must show; above 12 the part cannot be found. */
  readonly needed: number;
  /** The person with the best chance, when people do the searching. */
  readonly who?: string;
  /** The planet with the best chance, when there are several to search. */
  readonly where?: string;
  /** A seller has to be found first, by a roll of its own. */
  readonly seller?: boolean;
}

/**
 * The best chance today for any request: the most skilled searcher on the
 * planet where the part is easiest to find, the nearest of equal ones. A string
 * says why nobody can look. Needs the star map when planets count.
 */
export function searchOdds(
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
): string | ((request: IAcquisitionRequest) => ISearchOdds) {
  const { options, currentDate } = campaign;
  // Sorted least skilled first.
  const best = partSearchers(options, roster).at(-1);
  if (!best) return noSearcherAdvice(options);
  const places = searchPlaces(campaign);
  return (request) =>
    places
      .map((place) => ({
        needed: acquisitionTarget(
          request.availability,
          request.isConsumable,
          searchModifiers(campaign, place, request, currentDate),
          best.person?.target,
        ),
        who: best.person?.name,
        where: places.length > 1 ? place?.name : undefined,
        seller: options.planetAffectsParts === true && request.rollPerItem,
      }))
      .reduce((found, next) => (next.needed < found.needed ? next : found));
}
