/** The orders a refit places for its parts, and what it says it waits for. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';

import {
  batchId,
  createAcquisitionRequest,
  takeFromRequest,
} from '../../acquisition/shoppingList';
import { refundOrder } from '../../repair/orderPayment';
import {
  refitRequests,
  refitWait,
  setAsideForRefit,
  sparesOnTheWay,
} from '../refitDelivery';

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

describe('the share of an order that a refit takes', () => {
  const spare = {
    ...createAcquisitionRequest(
      {
        partId: 'medium-laser',
        partName: 'Medium Laser',
        quantity: 4,
        availability: AvailabilityRating.B,
        isConsumable: false,
        price: 100,
      },
      'req-1',
    ),
    status: 'in_transit' as const,
  };
  const at = (place: number, order = 'req-1', date = currentDate) =>
    batchId(order, date, 1000, place);
  const take = (
    quantity: number,
    listed: readonly string[],
    refunded: readonly string[],
    date = currentDate,
  ) => {
    const finances = refunded.reduce<ICampaign['finances']>(
      (ledger, orderId) =>
        refundOrder(
          { finances: ledger, currentDate, options: campaign.options },
          { orderId, price: 25, description: 'Cancelled' },
        ),
      { transactions: [], balance: new Money(0) },
    );
    const others = listed.map((id) => ({
      ...spare,
      id,
      quantity: 1,
      refitOrderId: 'refit-0',
    }));
    const list = { items: [spare, ...others] };
    const lots = sparesOnTheWay(list).map((lot) => ({ ...lot, quantity }));
    const { items } = setAsideForRefit(list, lots, 'refit-1', {
      currentDate: date,
      finances,
    });
    return items.filter((one) => !others.some(({ id }) => id === one.id));
  };

  it.each<[string, string[], string[], number]>([
    ['the first id', [], [], 0],
    ['the next id beside another share', [at(0)], [], 1],
    ['no id that was refunded', [], [at(0)], 1],
    ['no id of either kind, the refund last', [at(0)], [at(1)], 2],
    ['no id of either kind, the refund first', [at(1)], [at(0)], 2],
    ['the first id when another order was refunded', [], [at(0, 'req-2')], 0],
  ])('has %s, and its part of the price', (_which, listed, refunded, place) => {
    expect(take(1, listed, refunded)).toEqual([
      { ...spare, quantity: 3, price: 75 },
      {
        ...spare,
        id: at(place),
        splitFrom: 'req-1',
        quantity: 1,
        price: 25,
        refitOrderId: 'refit-1',
        takenOver: true,
      },
    ]);
  });

  it('starts from the first id again the next day', () => {
    const tomorrow = new Date('3025-06-16T00:00:00Z');
    expect(take(1, [], [at(0)], tomorrow)[1]!.id).toBe(
      at(0, 'req-1', tomorrow),
    );
  });

  it('is the order itself when the refit takes all of it', () => {
    expect(take(4, [], [at(0)])).toEqual([
      { ...spare, refitOrderId: 'refit-1', takenOver: true },
    ]);
  });
});
