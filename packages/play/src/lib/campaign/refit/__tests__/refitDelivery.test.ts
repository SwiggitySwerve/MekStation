/** The orders a refit places for its parts, and what it says it waits for. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignType } from '@/types/campaign/CampaignType';

import { batchId, takeFromRequest } from '../../acquisition/shoppingList';
import { refitRequests, refitWait } from '../refitDelivery';

const currentDate = new Date('3025-06-15T00:00:00Z');
const campaign = {
  campaignType: CampaignType.MERCENARY,
  currentDate,
  missions: new Map(),
  options: {},
} as unknown as ICampaign;

it('rates a system by its name and searches for armor by the lot', () => {
  expect(
    refitRequests(campaign, 'refit-1', [
      {
        partId: 'engine',
        value: 1,
        stock: {
          partId: 'Engine 250 Fusion (50 Tons)',
          name: 'Engine 250 Fusion (50 Tons)',
          quantity: 1,
        },
      },
      {
        partId: 'standard-armor-pt',
        value: 1,
        stock: {
          partId: 'Stealth Armor Points',
          name: 'Stealth Armor Points',
          quantity: 160,
          soldBy: 80,
        },
      },
    ]),
  ).toMatchObject([
    // Engine.java STANDARD_FUSION_TA: E from 2780 to 3049.
    { partId: 'engine-250-fusion-50-tons', availability: AvailabilityRating.E },
    { availability: AvailabilityRating.X, quantity: 160, unitsPerRoll: 80 },
  ]);
});

it('orders each part with its own rating, and one nothing rates with D', () => {
  const orders = refitRequests(campaign, 'refit-1', [
    { partId: 'medium-laser', value: 1 },
    { partId: 'er-large-laser', value: 1 },
    { partId: 'gyro', value: 1 },
  ]);
  expect(orders.map(({ availability }) => availability)).toEqual([
    AvailabilityRating.B,
    // Lost technology in 3025.
    AvailabilityRating.X,
    AvailabilityRating.D,
  ]);
});

it('marks what the campaign bars on the day of the order', () => {
  const barred = (options: object) =>
    refitRequests({ ...campaign, options } as unknown as ICampaign, 'refit-1', [
      { partId: 'medium-laser', value: 1 },
      { partId: 'er-large-laser', value: 1 },
    ]).map(({ barredWhenOrdered }) => barredWhenOrdered);
  expect(barred({ noExtinctParts: true })).toEqual([undefined, true]);
  expect(barred({})).toEqual([undefined, undefined]);
});

it('names a part once when some of it was found before the rest', () => {
  const [order] = refitRequests(campaign, 'refit-1', [
    { partId: 'medium-laser', name: 'Medium Laser', value: 3, quantity: 3 },
  ]);
  const found = takeFromRequest(
    { items: [order!] },
    order!,
    1,
    batchId(order!.id, currentDate, 0, 0),
    { status: 'in_transit', deliveryDate: '3025-07-01T00:00:00.000Z' },
  );
  expect(found.items).toHaveLength(2);
  // Two are still looked for, so no date is known.
  expect(refitWait({ ...campaign, shoppingList: found }, 'refit-1')).toEqual({
    parts: ['3 × Medium Laser'],
  });
});
