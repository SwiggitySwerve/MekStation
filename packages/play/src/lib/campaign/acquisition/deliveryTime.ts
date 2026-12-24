import type { ICampaignOptions } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';

import { addCampaignDays, addCampaignMonths } from '../campaignCalendar';

export type RandomFn = () => number;
export type TransitUnit = NonNullable<
  ICampaignOptions['acquisitionTransitUnit']
>;

const AVAILABILITY_INDEX: Record<AvailabilityRating, number> = {
  [AvailabilityRating.A]: 0,
  [AvailabilityRating.B]: 1,
  [AvailabilityRating.C]: 2,
  [AvailabilityRating.D]: 3,
  [AvailabilityRating.E]: 4,
  [AvailabilityRating.F]: 5,
  [AvailabilityRating.X]: 6,
};

export function roll1d6(random: RandomFn = Math.random): number {
  return Math.floor(random() * 6) + 1;
}

/**
 * Roll how many transit units a delivery of an availability number takes.
 * MekHQ e7adc2c6f Campaign.java:5641-5646 (Campaign Operations p. 51).
 */
export function transitUnitsFor(
  availability: number,
  random: RandomFn = Math.random,
): number {
  const BASE_MODIFIER = 7;
  const rawTime = (BASE_MODIFIER + roll1d6(random) + availability) / 4;
  return Math.max(1, Math.floor(rawTime));
}

/**
 * Roll how many transit units a part takes. The number has no unit of its own:
 * deliveryDateFrom turns it into a date with the campaign's transit unit.
 */
export function rollTransitUnits(
  availability: AvailabilityRating,
  random: RandomFn = Math.random,
): number {
  return transitUnitsFor(AVAILABILITY_INDEX[availability], random);
}

/**
 * The date `transitUnits` of the campaign's transit unit after `ordered`,
 * stepping through the calendar. Months unless the campaign says otherwise.
 * MekHQ e7adc2c6f Campaign.java:5648-5654; default CampaignOption.java:268-269.
 */
export function deliveryDateFrom(
  ordered: Date,
  transitUnits: number,
  unit: TransitUnit = 'month',
): Date {
  switch (unit) {
    case 'month':
      return addCampaignMonths(ordered, transitUnits);
    case 'week':
      return addCampaignDays(ordered, transitUnits * 7);
    case 'day':
      return addCampaignDays(ordered, transitUnits);
  }
}
