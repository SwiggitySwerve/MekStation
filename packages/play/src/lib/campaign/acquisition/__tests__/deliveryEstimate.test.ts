/** The time told before an order is the time its delivery really takes. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap } from '@/lib/starmap/starMap';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

import { deliveryEstimate } from '../deliveryEstimate';
import { rollTransitUnits } from '../deliveryTime';
import { searchPlaces } from '../searchPlaces';

const campaign = (options: object): ICampaign =>
  ({
    currentDate: new Date('3025-06-15T00:00:00Z'),
    campaignType: CampaignType.MERCENARY,
    options: {
      ...createDefaultCampaignOptions(),
      useAcquisitionSystem: true,
      ...options,
    },
  }) as unknown as ICampaign;

/** Enough evenly spread rolls to meet every outcome of the dice. */
const rolls = (roll: (random: () => number) => number): number[] => {
  let seed = 1;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  return Array.from({ length: 4_000 }, () => roll(random));
};

it.each(Object.values(AvailabilityRating))(
  'tells the shortest and the longest delivery of availability %s',
  (rating) => {
    const times = rolls((random) => rollTransitUnits(rating, random));
    const text = deliveryEstimate(
      campaign({ planetAffectsParts: false, acquisitionTransitUnit: 'week' }),
      rating,
    );
    const numbers = (text.match(/\d+/g) ?? []).map(Number);
    expect(numbers[0]).toBe(Math.min(...times));
    expect(numbers.at(-1)).toBe(Math.max(...times));
    expect(text).toMatch(/weeks? after it is found\.$/);
  },
);

it('tells the average time from the planet the campaign is on', async () => {
  await loadStarMap();
  const near = campaign({ planetAffectsParts: true, partSearchJumps: 0 });
  const [here] = searchPlaces(near);
  if (!here) throw new Error('No planet to search.');
  const times = rolls((random) => here.deliveryDays(random));
  const average = times.reduce((sum, one) => sum + one, 0) / times.length;
  const text = deliveryEstimate(near, AvailabilityRating.C);
  expect(Number(text.match(/about (\d+) days/)?.[1])).toBeCloseTo(average, -1);
  expect(text).not.toContain('other planets');
  expect(
    deliveryEstimate(
      campaign({ planetAffectsParts: true, partSearchJumps: 1 }),
      AvailabilityRating.C,
    ),
  ).toContain('later from other planets');
});

it('has nobody to find a part where parts are simply ordered', () => {
  expect(
    deliveryEstimate(
      campaign({ useAcquisitionSystem: false }),
      AvailabilityRating.C,
    ),
  ).toMatch(/after the order is sent\.$/);
});
