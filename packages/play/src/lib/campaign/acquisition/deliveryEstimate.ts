/** How long a part takes to arrive, told before it is ordered. */
import type { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { plural } from '@/utils/formatting/plural';

import { rollTransitUnits } from './deliveryTime';
import { searchPlaces, sendsByDistance } from './searchPlaces';

const lowest = (): number => 0;
const highest = (): number => 1 - Number.EPSILON;

/**
 * The time for a part of this availability, as a sentence. From a planet the
 * dice are many, so the average is told; otherwise one die leaves a short
 * range. Needs the star map when planets count (loadStarMap).
 */
export function deliveryEstimate(
  campaign: ICampaign,
  availability: AvailabilityRating,
): string {
  const { options } = campaign;
  const from = options.useAcquisitionSystem ? 'after it is found' : '';
  const places = options.useAcquisitionSystem ? searchPlaces(campaign) : [];
  const here = places[0];
  if (here && sendsByDistance(options, here)) {
    const days = Math.round(
      (here.deliveryDays(lowest) + here.deliveryDays(highest)) / 2,
    );
    const farther = places.length > 1 ? ', later from other planets' : '';
    return `Arrives about ${plural(days, 'day')} ${from}${farther}.`;
  }
  const least = rollTransitUnits(availability, lowest);
  const most = rollTransitUnits(availability, highest);
  const time = plural(most, options.acquisitionTransitUnit ?? 'month');
  return `Arrives ${least < most ? `${least} to ` : ''}${time} ${from || 'after the order is sent'}.`;
}
