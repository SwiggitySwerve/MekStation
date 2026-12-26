/**
 * What an order for a repair is rated as. A ticket asks for armor and structure
 * by the point and for a gyro or cockpit without its type, so the part itself
 * does not say how rare it is; the unit that needs it does. With several units
 * the part hardest to find counts, as the dearest price does (`unitPartOrder`).
 */
import type { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IUnitMaxState,
  IUnitSpares,
} from '@/types/campaign/UnitCombatState';

import { partAvailability } from '../acquisition/partTechnology';
import { sparesOf } from '../maxState/knownSpares';
import { partIdFor } from '../partIdentity';
import { needingTickets } from './supplyPrice';

/** The system of a unit that a part id without a type stands for. */
function systemOf(partId: string): keyof IUnitSpares | undefined {
  if (partId === partIdFor('standard-armor-pt')) return 'armor';
  if (partId.startsWith('internal-structure-')) return 'frame';
  return partId === 'gyro' || partId === 'cockpit' ? partId : undefined;
}

function kindOn(limits: IUnitMaxState, partId: string): string | undefined {
  const system = systemOf(partId);
  const name = system && sparesOf(limits)?.[system];
  if (!name) return undefined;
  const place = partId.replace(/^internal-structure-/, '');
  return partIdFor(system === 'frame' ? `${place} ${name}` : name);
}

const RATINGS = 'ABCDEFX';

/** The rating of an order placed in `year`, and what it is the rating of. */
export interface IOrderRating {
  /** Undefined for a part nothing rates; then the player says. */
  readonly availability?: AvailabilityRating;
  /** Set where it is not the ordered part itself. */
  readonly ratedAs?: string;
}

export function orderRating(
  campaign: ICampaign,
  part: string,
  year = campaign.currentDate.getUTCFullYear(),
): IOrderRating {
  const partId = partIdFor(part);
  const rate = (kind: string) => {
    const availability = partAvailability(campaign, kind, year);
    return {
      ...(availability && { availability }),
      ...(kind !== partId && { ratedAs: kind }),
    };
  };
  const [hardest] = needingTickets(campaign, partId)
    .flatMap(({ unitId }) => {
      const limits = campaign.unitMaxStates?.[unitId];
      return (limits && kindOn(limits, partId)) ?? [];
    })
    .map(rate)
    .filter(({ availability }) => availability)
    .toSorted(
      (a, b) =>
        RATINGS.indexOf(b.availability ?? 'A') -
        RATINGS.indexOf(a.availability ?? 'A'),
    );
  return hardest ?? rate(partId);
}
