/** Where a part order may go from each status (`acquisition/RULES.md`). */
import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  type AcquisitionStatus,
  AvailabilityRating,
  type IAcquisitionRequest,
} from '@/types/campaign/acquisition/acquisitionTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';

import { createAcquisitionProcessor } from '../../processors/acquisitionProcessor';
import {
  batchId,
  createAcquisitionRequest,
  removeRequest,
  takeFromRequest,
  updateRequest,
} from '../shoppingList';

const TODAY = new Date('3025-01-15T00:00:00.000Z');
const FOUND = {
  status: 'in_transit',
  deliveryDate: TODAY.toISOString(),
} as const;

const STATUSES: readonly AcquisitionStatus[] = [
  'pending',
  'rolling',
  'in_transit',
  'delivered',
  'failed',
];
const ALLOWED: readonly string[] = [
  'pending > pending',
  'pending > in_transit',
  'in_transit > delivered',
];
const MOVES = STATUSES.flatMap((from) => STATUSES.map((to) => ({ from, to })));

const order = (status: AcquisitionStatus): IAcquisitionRequest => ({
  ...createAcquisitionRequest(
    {
      partId: 'medium-laser',
      partName: 'Medium Laser',
      quantity: 3,
      availability: AvailabilityRating.C,
      isConsumable: false,
      price: 120_000,
    },
    'req-1',
  ),
  status,
});

/** What stores hold after one more campaign day with this list. */
function storesAfterDay(
  shoppingList: IShoppingList,
  partsInventory: ICampaign['partsInventory'] = [],
  useAcquisitionSystem = false,
) {
  const { campaign } = createAcquisitionProcessor().process(
    {
      id: 'campaign-1',
      currentDate: TODAY,
      options: {
        ...createDefaultCampaignOptions(),
        useAcquisitionSystem,
      },
      missions: new Map(),
      shoppingList,
      partsInventory,
    } as unknown as ICampaign,
    TODAY,
  );
  return campaign;
}

it.each(MOVES.filter(({ from, to }) => ALLOWED.includes(`${from} > ${to}`)))(
  'moves an order from $from to $to with its details',
  ({ from, to }) => {
    const before = order(from);
    const after = updateRequest({ items: [before] }, 'req-1', {
      status: to,
      attempts: 4,
    });
    expect(after.items).toEqual([{ ...before, status: to, attempts: 4 }]);
  },
);

it.each(MOVES.filter(({ from, to }) => !ALLOWED.includes(`${from} > ${to}`)))(
  'leaves the list as it is instead of moving an order from $from to $to',
  ({ from, to }) => {
    const list = { items: [order(from)] };
    const change = { status: to, attempts: 4 };
    expect(updateRequest(list, 'req-1', change)).toBe(list);
    expect(takeFromRequest(list, order(from), 3, 'batch', change)).toBe(list);
    expect(takeFromRequest(list, order(from), 1, 'batch', change)).toBe(list);
  },
);

it.each(STATUSES)('changes other details of an order that is %s', (status) => {
  const list = { items: [order(status)] };
  const change = { refitOrderId: 'refit-1', takenOver: true } as const;
  expect(updateRequest(list, 'req-1', change).items).toEqual([
    { ...order(status), ...change },
  ]);
  expect(
    takeFromRequest(list, order(status), 1, 'share', change).items,
  ).toEqual([
    { ...order(status), quantity: 2, price: 80_000 },
    {
      ...order(status),
      ...change,
      id: 'share',
      splitFrom: 'req-1',
      quantity: 1,
      price: 40_000,
    },
  ]);
});

it.each([1, 3])(
  'finds %s units of an order cancelled since for nobody',
  (count) => {
    const pending = order('pending');
    const cancelled = removeRequest({ items: [pending] }, pending.id);
    const late = takeFromRequest(
      cancelled,
      pending,
      count,
      batchId(pending.id, TODAY, 0, 0),
      FOUND,
    );
    // Its money went back, so it brings nothing into stores.
    expect(storesAfterDay(late).partsInventory).toEqual([]);
  },
);

it.each([1, 3])(
  'puts an order into stores once when a search finds %s of it again',
  (count) => {
    const pending = order('pending');
    const arrived = storesAfterDay(
      updateRequest({ items: [pending] }, pending.id, FOUND),
    );
    expect(arrived.partsInventory).toHaveLength(1);
    const late = takeFromRequest(
      arrived.shoppingList!,
      pending,
      count,
      batchId(pending.id, TODAY, 0, 0),
      FOUND,
    );
    expect(storesAfterDay(late, arrived.partsInventory).partsInventory).toEqual(
      arrived.partsInventory,
    );
  },
);

it.each(STATUSES)('keeps the status of an order that is %s', (status) => {
  const list = { items: [order(status)] };
  const change = { status: undefined, attempts: 4 };
  expect(updateRequest(list, 'req-1', change)).toBe(list);
  expect(takeFromRequest(list, order(status), 3, 'batch', change)).toBe(list);
  expect(takeFromRequest(list, order(status), 1, 'batch', change)).toBe(list);
});

it.each([0, -1, NaN, 4, Infinity])(
  'leaves an order of three as it is when %s of it are taken',
  (count) => {
    const list = { items: [order('pending')] };
    expect(takeFromRequest(list, order('pending'), count, 'batch', FOUND)).toBe(
      list,
    );
  },
);

describe('a search that still holds the order from before a part arrived', () => {
  const stale = order('pending');
  const batch = (place: number) => batchId(stale.id, TODAY, 0, place);
  /** One of the three found, and in stores. */
  const arrived = () => {
    const first = { items: [stale] };
    return storesAfterSearch(
      takeFromRequest(first, stale, 1, batch(0), FOUND),
      [],
    );
  };
  /** A delivery only: what is not found yet stays pending. */
  function storesAfterSearch(
    list: IShoppingList,
    stores: ICampaign['partsInventory'],
  ) {
    const waiting = list.items.map((item) =>
      item.status === 'pending'
        ? { ...item, attempts: 1, lastAttemptDate: TODAY.toISOString() }
        : item,
    );
    const { shoppingList, partsInventory } = storesAfterDay(
      { items: waiting },
      stores,
      true,
    );
    return { list: shoppingList!, stores: partsInventory! };
  }
  const total = (items: readonly { quantity: number; price?: number }[]) => [
    items.reduce((sum, { quantity }) => sum + quantity, 0),
    items.reduce((sum, { price = 0 }) => sum + price, 0),
  ];

  it.each([
    [1, [1, 1, 1]],
    [2, [2, 1]],
  ])(
    'takes %s more from what is left, for what is left of the price',
    (count, quantities) => {
      const before = arrived();
      expect(total(before.stores)[0]).toBe(1);
      const after = storesAfterSearch(
        takeFromRequest(before.list, stale, count, batch(1), FOUND),
        before.stores,
      );
      expect(after.list.items.map(({ quantity }) => quantity)).toEqual(
        quantities,
      );
      expect(total(after.list.items)).toEqual([3, 120_000]);
      expect(total(after.stores)[0]).toBe(1 + count);
    },
  );

  it('takes nothing when it asks for all three again', () => {
    const { list } = arrived();
    expect(takeFromRequest(list, stale, 3, batch(1), FOUND)).toBe(list);
  });

  it('does not find the same batch twice', () => {
    const { list } = arrived();
    const before = JSON.stringify(list);
    expect(() => takeFromRequest(list, stale, 1, batch(0), FOUND)).toThrow(
      'already exists',
    );
    expect(JSON.stringify(list)).toBe(before);
  });
});

it('splits a price that does not divide without losing a C-bill', () => {
  const whole = { ...order('pending'), price: 100 };
  const list = ['a', 'b', 'c'].reduce<IShoppingList>(
    (rest, id) => takeFromRequest(rest, whole, 1, id, FOUND),
    { items: [whole] },
  );
  expect(
    list.items.map(({ id, splitFrom, quantity, price }) => ({
      id,
      splitFrom,
      quantity,
      price,
    })),
  ).toEqual([
    { id: 'req-1', splitFrom: undefined, quantity: 1, price: 33 },
    { id: 'a', splitFrom: 'req-1', quantity: 1, price: 33 },
    { id: 'b', splitFrom: 'req-1', quantity: 1, price: 34 },
  ]);
});
