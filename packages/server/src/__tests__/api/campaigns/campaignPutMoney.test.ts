/**
 * The item PUT prices every trade of a save again from the record it stores.
 * Each row alters what an honest page would send, through the real route.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { batchId } from '@/lib/campaign/acquisition/shoppingList';
import { companyPartPrice } from '@/lib/campaign/contracts/employerSupport';
import { savedMoneyRefusal } from '@/lib/campaign/finances/savedMoneyRefusal';
import {
  partSalePrice,
  sellPartsFromCampaign,
} from '@/lib/campaign/markets/partSale';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { sellUnitFromCampaign } from '@/lib/campaign/markets/unitSale';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { trainingTransactionId } from '@/lib/campaign/progression/skillTrainingEntry';
import {
  setAsideForRefit,
  sparesOnTheWay,
} from '@/lib/campaign/refit/refitDelivery';
import { payForOrder, refundOrder } from '@/lib/campaign/repair/orderPayment';
import { recordTransaction } from '@/lib/finances/FinanceService';
import idHandler from '@/pages/api/campaigns/[id]';
import { storedSalePrice } from '@/services/campaignPersistence/storedSalePrice';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPilotRepository, getPilotService } from '@/services/pilots';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { PilotType } from '@/types/pilot';

let mockJournal = true;
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => mockJournal,
}));
afterEach(() => {
  mockJournal = true;
});

type Roster = NonNullable<Parameters<typeof buildSerializedCampaign>[3]>;

const LOCUST = {
  unitId: 'unit-a',
  unitRef: 'locust-lct-1v',
  unitSource: 'canonical',
  unitName: 'Locust LCT-1V',
  chassisVariant: 'LCT-1V',
  readiness: 'Ready',
} as const;

const OFFER = {
  id: 'umo-1',
  unitId: 'locust-lct-1v',
  unitName: 'Locust LCT-1V',
  rarity: UnitMarketRarity.UNCOMMON,
  marketType: UnitMarketType.OPEN,
  quality: 'C',
  pricePercent: 100,
  baseCost: 1_512_400,
  expirationDate: '3025-07-31',
} as const;

const LASERS: IPartsInventoryItem = {
  inventoryId: 'lot-1',
  partId: 'Medium Laser',
  partName: 'Medium Laser',
  quantity: 4,
  source: 'acquisition',
  acquiredAt: '3025-01-01T00:00:00.000Z',
};

const base = (): ICampaignWithCommand => {
  const campaign = buildPopulatedCampaign();
  const root = campaign.forces.get(campaign.rootForceId)!;
  return {
    ...campaign,
    id: 'money',
    forces: new Map([[root.id, { ...root, unitIds: ['unit-a'] }]]),
    finances: { ...campaign.finances, balance: new Money(5_000_000) },
    unitMarket: [OFFER],
    partsInventory: [LASERS],
  };
};

const roster = (units: readonly object[]): Roster =>
  ({
    campaignId: 'money',
    pilots: [],
    units,
    missions: [],
  }) as unknown as Roster;

const envelope = (
  campaign: ICampaign,
  units: readonly object[] = [LOCUST],
): SerializedCampaign =>
  buildSerializedCampaign(campaign, 'device', 1, roster(units));

async function put(
  record: SerializedCampaign,
  baseVersion: number,
): Promise<{ status: number; body: { code?: string; error?: string } }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: 'money' },
    body: { envelope: record, baseVersion } as unknown as Body,
  });
  await idHandler(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as { code?: string; error?: string },
  };
}

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'put-money-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'campaigns.db') }).initialize();
});
afterEach(async () => {
  resetSQLiteService();
  await rm(folder, { recursive: true, force: true });
});

const sold = (price: number) => (campaign: ICampaign) => ({
  ...campaign,
  ...sellUnitFromCampaign(campaign, LOCUST, price),
});
const order = (id: string) => ({
  id,
  partId: 'medium-laser',
  partName: 'Medium Laser',
  quantity: 2,
  availability: AvailabilityRating.C,
  isConsumable: false,
  status: 'pending' as const,
  attempts: 0,
});
const ordered = (price: number) => (campaign: ICampaign) => ({
  ...campaign,
  finances: payForOrder(campaign, {
    orderId: 'o-1',
    price,
    type: TransactionType.PartPurchase,
    description: 'Ordered 2 Medium Laser',
  }),
  shoppingList: { items: [order('o-1')] },
});
const refunded =
  (price: number, orderId = 'o-1') =>
  (campaign: ICampaign) => ({
    ...campaign,
    finances: refundOrder(campaign, {
      orderId,
      price,
      description: 'Cancelled',
    }),
    shoppingList: { items: [] },
  });
const income = (campaign: ICampaign) => ({
  ...campaign,
  finances: recordTransaction(campaign.finances, {
    id: 'tx-day',
    type: TransactionType.Income,
    amount: new Money(1_000),
    date: campaign.currentDate,
    description: 'Contract pay',
  }),
});

/** An honest change, and the same change altered in the company's favour. */
it('takes honest money changes and refuses altered ones, saving nothing', async () => {
  const start = base();
  expect((await put(envelope(start), 0)).status).toBe(200);

  const price = storedSalePrice(start, LOCUST)!;
  expect(price).toBeGreaterThan(0);
  const lasers = partSalePrice(start, 'medium-laser', 2);
  expect(lasers).toBeGreaterThan(0);
  const two = companyPartPrice(start, 'medium-laser', 2);
  const bought = purchaseUnit(start, 'umo-1', []).campaign!;
  const gained = { ...LOCUST, unitId: 'bought-umo-1' };
  const richer = (campaign: ICampaign, by: number): ICampaign => ({
    ...campaign,
    finances: {
      ...campaign.finances,
      balance: campaign.finances.balance.add(new Money(by)),
    },
  });
  const cheaper = (campaign: ICampaign, id: string): ICampaign => {
    const entry = campaign.finances.transactions.find((tx) => tx.id === id)!;
    return richer(
      {
        ...campaign,
        finances: {
          ...campaign.finances,
          transactions: campaign.finances.transactions.map((tx) =>
            tx === entry ? { ...tx, amount: new Money(1) } : tx,
          ),
        },
      },
      entry.amount.amount - 1,
    );
  };
  const sale = {
    ...start,
    ...sellPartsFromCampaign(start, 'medium-laser', 2),
  };

  const altered: [string, SerializedCampaign, RegExp][] = [
    ['a balance nothing explains', envelope(richer(start, 1_000)), /balance/],
    ['an old entry made cheaper', envelope(cheaper(start, 'txn-2')), /Earlier/],
    [
      'an old entry dropped',
      envelope({ ...start, finances: { ...start.finances, transactions: [] } }),
      /Earlier/,
    ],
    [
      'a unit bought for less',
      envelope(cheaper(bought, 'tx-purchase-umo-1'), [LOCUST, gained]),
      /paid for/,
    ],
    ['a unit nobody paid for', envelope(start, [LOCUST, gained]), /paid for/],
    [
      'a unit nobody offered',
      envelope(start, [LOCUST, { ...LOCUST, unitId: 'bought-umo-9' }]),
      /Offer not found/,
    ],
    ['a unit sold too dear', envelope(sold(price + 1)(start), []), /sells for/],
    ['a sold unit that stays', envelope(sold(price)(start)), /still here/],
    [
      'parts that stay in stores',
      envelope({ ...sale, partsInventory: [LASERS] }),
      /worth/,
    ],
    ['an order at half price', envelope(ordered(two / 2)(start)), /order/],
    ['a refund without an order', envelope(refunded(500)(start)), /refund/],
  ];
  for (const [what, record, reason] of altered) {
    const { status, body } = await put(record, 1);
    expect([what, status, body.code]).toEqual([what, 403, 'MONEY_MISMATCH']);
    expect(body.error).toMatch(reason);
  }

  const honest: [string, SerializedCampaign][] = [
    ['pay of a day', envelope(income(start))],
    ['a purchase', envelope(bought, [LOCUST, gained])],
    ['a unit sale', envelope(sold(price)(start), [])],
    ['a part sale', envelope(sale)],
    ['an order', envelope(ordered(two)(start))],
    [
      'an order cancelled before the save',
      envelope(refunded(two)(ordered(two)(start))),
    ],
  ];
  // Each is judged against the same stored record, on a database of its own.
  for (const [what, record] of honest) {
    resetSQLiteService();
    const file = `${what.replaceAll(' ', '-')}.db`;
    getSQLiteService({ path: path.join(folder, file) }).initialize();
    expect((await put(envelope(start), 0)).status).toBe(200);
    expect([what, (await put(record, 1)).status]).toEqual([what, 200]);
  }
});

it('counts a sale once and two equally priced sales twice', async () => {
  const campaign = base();
  const root = campaign.forces.get(campaign.rootForceId)!;
  const twin = { ...LOCUST, unitId: 'unit-b' };
  const start = {
    ...campaign,
    forces: new Map([
      [root.id, { ...root, unitIds: [LOCUST.unitId, twin.unitId] }],
    ]),
  };
  expect((await put(envelope(start, [LOCUST, twin]), 0)).status).toBe(200);
  const price = storedSalePrice(start, LOCUST)!;
  expect(price).toBeGreaterThan(0);
  expect(storedSalePrice(start, twin)).toBe(price);
  const once = sold(price)(start);
  const twice = sold(price)(once);
  const answer = await put(envelope(twice, [twin]), 1);
  expect([answer.status, answer.body.code]).toEqual([403, 'MONEY_MISMATCH']);
  expect(answer.body.error).toMatch(/payment.*more than once/i);

  // The refusal kept the original version, both units and their balance.
  const both = { ...once, ...sellUnitFromCampaign(once, twin, price) };
  expect((await put(envelope(both, []), 1)).status).toBe(200);
});

it('cannot pay an earlier entry again in a different save', async () => {
  const start = base();
  expect((await put(envelope(start), 0)).status).toBe(200);
  const paid = income(start);
  expect((await put(envelope(paid), 1)).status).toBe(200);
  const again = { ...income(paid), name: 'An unrelated edit' };
  expect((await put(envelope(again), 2)).status).toBe(403);
  expect((await put(envelope({ ...paid, name: again.name }), 2)).status).toBe(
    200,
  );
});

describe('one payment per obligation on a shared campaign', () => {
  const saved = envelope(income(base())).body;
  const again = envelope(income(income(base()))).body;
  const refuse = (before: typeof saved, next: typeof saved) =>
    savedMoneyRefusal(before, next, storedSalePrice, true);

  it('checks an earlier payment before filtering out the known IDs', () => {
    expect(refuse(saved, again)).toMatch(/payment.*more than once/i);
  });

  it('checks a duplicate even if the first copy is new', () => {
    expect(refuse(envelope(base()).body, again)).toMatch(
      /payment.*more than once/i,
    );
  });

  it('accepts old duplicates without allowing another copy', () => {
    expect(refuse(again, { ...again, name: 'Renamed' })).toBeUndefined();
    const third = envelope(income(income(income(base())))).body;
    expect(refuse(again, third)).toMatch(/payment.*more than once/i);
  });

  it.each([
    ['amount', { amount: 1017 }],
    ['type', { type: TransactionType.Expense }],
  ] as const)('does not let a known ID hide a changed %s', (_, changes) => {
    const earlier = saved.finances.transactions;
    const changed = { ...earlier.at(-1)!, ...changes };
    expect(
      refuse(saved, {
        ...saved,
        finances: {
          ...saved.finances,
          transactions: [...earlier.slice(0, -1), changed],
        },
      }),
    ).toMatch(/earlier.*payment|payment.*changed/i);
  });

  it('does not let a shared save forget a payment and then add it again', () => {
    expect(refuse(saved, envelope(base()).body)).toMatch(/earlier.*payment/i);
  });

  it('matches every stored copy even if old payments with one ID differ', () => {
    const entries = saved.finances.transactions;
    const second = { ...entries.at(-1)!, amount: 18 };
    const legacy = {
      ...saved,
      finances: { ...saved.finances, transactions: [...entries, second] },
    };
    expect(
      refuse(legacy, {
        ...legacy,
        finances: {
          ...legacy.finances,
          transactions: [{ ...second, description: 'Renamed' }, ...entries],
        },
      }),
    ).toBeUndefined();
    expect(refuse(legacy, again)).toMatch(/earlier.*payment/i);
  });

  it('permits only one new payment after a room reorders the old ones', () => {
    const prior = [...saved.finances.transactions].reverse();
    const fresh = { ...prior[0], id: 'new-sale' };
    const withCopies = (count: number) => ({
      ...saved,
      finances: {
        ...saved.finances,
        transactions: [...prior, ...Array.from({ length: count }, () => fresh)],
      },
    });
    expect(refuse(saved, withCopies(1))).toBeUndefined();
    expect(refuse(saved, withCopies(2))).toMatch(/payment.*more than once/i);
    const repeated = [...prior, prior[0]];
    expect(
      refuse(saved, {
        ...saved,
        finances: { ...saved.finances, transactions: repeated },
      }),
    ).toMatch(/payment.*more than once/i);
  });

  it('allows a room to report its ledger in a different order', () => {
    expect(
      refuse(saved, {
        ...saved,
        finances: {
          ...saved.finances,
          transactions: [...saved.finances.transactions].reverse(),
        },
      }),
    ).toBeUndefined();
  });
});

it('answers a stale save with the stored record, not with a money refusal', async () => {
  const start = base();
  await put(envelope(start), 0);
  expect((await put(envelope(income(start)), 1)).status).toBe(200);
  expect((await put(envelope(start), 1)).status).toBe(409);
});

it('takes the parts a refit ordered, and no order that drops its refit', async () => {
  // The refit price paid for them, and they never enter stores.
  const start = base();
  await put(envelope(start), 0);
  const refit = {
    ...start,
    shoppingList: { items: [{ ...order('o-1'), refitOrderId: 'refit-1' }] },
  };
  expect((await put(envelope(refit), 1)).status).toBe(200);
  const freed = { ...start, shoppingList: { items: [order('o-1')] } };
  expect((await put(envelope(freed), 2)).body.error).toMatch(/not paid/);
});

it('takes a paid order a refit took over in part and gave back', async () => {
  const start = base();
  const two = companyPartPrice(start, 'medium-laser', 2);
  await put(envelope(start), 0);
  const paid = ordered(two)(start);
  await put(envelope(paid), 1);
  const [whole] = paid.shoppingList!.items;
  const id = batchId(whole!.id, start.currentDate, 1000, 0);
  const split = (count: number, more: object) => ({
    ...paid,
    shoppingList: {
      items: [
        { ...whole!, quantity: 1 },
        { ...whole!, id, quantity: count, splitFrom: whole!.id, ...more },
      ],
    },
  });
  const taken = { refitOrderId: 'refit-1', takenOver: true as const };
  // More than was paid for is an order of its own, whoever holds it.
  expect((await put(envelope(split(2, taken)), 2)).body.error).toMatch(
    /not paid/,
  );
  expect((await put(envelope(split(1, taken)), 2)).status).toBe(200);
  expect((await put(envelope(split(1, {})), 3)).status).toBe(200);
});

describe('a paid order whose units have left it', () => {
  const start = base();
  const price = companyPartPrice(start, 'medium-laser', 2);
  const paid = ordered(price)(start);
  const [whole] = paid.shoppingList!.items;
  const holding = (campaign: ICampaign, ...items: object[]): ICampaign =>
    ({ ...campaign, shoppingList: { items } }) as ICampaign;
  const onItsWay = { ...whole!, status: 'in_transit' as const };
  const share = {
    ...onItsWay,
    id: batchId('o-1', start.currentDate, 1000, 0),
    splitFrom: 'o-1',
  };
  const one = { quantity: 1 };
  const arrived = { ...whole!, status: 'delivered' as const };
  const refundOf = (campaign: ICampaign, amount: number): ICampaign => ({
    ...campaign,
    finances: refunded(amount)(campaign).finances,
  });
  const store = async (campaign: ICampaign) => {
    await put(envelope(start), 0);
    expect((await put(envelope(campaign), 1)).status).toBe(200);
  };

  it.each([
    ['replaced by', [share]],
    ['kept beside', [arrived, share]],
  ])('refuses a delivered order %s a new one', async (_how, items) => {
    await store(holding(paid, arrived));
    expect(
      (await put(envelope(holding(paid, ...items)), 2)).body.error,
    ).toMatch(/not paid/);
  });

  it.each<[string, object, ...object[]]>([
    ['grows', whole!, { ...whole!, quantity: 3 }],
    ['grows with a batch', whole!, { ...whole!, quantity: 3 }, share],
    ['asks for another part', whole!, { ...whole!, partId: 'gauss-rifle' }],
    ['is sent again from stores', arrived, onItsWay],
  ])(
    'refuses an order the record knows that %s',
    async (_how, known, ...items) => {
      await store(holding(paid, known));
      expect(
        (await put(envelope(holding(paid, ...items)), 2)).body.error,
      ).toMatch(/not paid/);
    },
  );

  it('refuses one payment for two parts', async () => {
    await store(start);
    const both = holding(paid, whole!, { ...share, partId: 'gauss-rifle' });
    expect((await put(envelope(both), 2)).body.error).toMatch(/not paid/);
  });

  it('takes a known order that is found in two steps and arrives', async () => {
    await store(paid);
    const found = holding(paid, { ...whole!, ...one }, { ...share, ...one });
    expect((await put(envelope(found), 2)).status).toBe(200);
    const here = holding(
      paid,
      { ...onItsWay, ...one },
      { ...share, ...one, status: 'delivered' },
    );
    expect((await put(envelope(here), 3)).status).toBe(200);
  });

  it('takes an old save whose repeated ids the page told apart', async () => {
    const old = holding(paid, whole!, whole!);
    await put(envelope(old), 0);
    const opened = deserializeCampaignBody(envelope(old).body);
    expect(opened.shoppingList!.items[1]!.id).not.toBe('o-1');
    expect((await put(envelope(opened), 1)).status).toBe(200);
    // Told apart in the record now, and still the same orders.
    expect((await put(envelope(opened), 2)).status).toBe(200);
  });

  it('refuses to refund units that stay on their way', async () => {
    await store(holding(paid, onItsWay));
    const kept = holding(refundOf(paid, price), share);
    expect((await put(envelope(kept), 2)).body.error).toMatch(/refund/);
    const hidden = { ...share, id: `${share.id}0`, quantity: -2 };
    const masked = holding(refundOf(paid, price), share, hidden);
    expect((await put(envelope(masked), 2)).body.error).toMatch(/refund/);
    // The same in two saves: first an honest split, then too large a refund.
    const split = holding(paid, { ...onItsWay, ...one }, { ...share, ...one });
    expect((await put(envelope(split), 2)).status).toBe(200);
    const rest = { ...share, ...one };
    const all = holding(refundOf(paid, price), rest);
    expect((await put(envelope(all), 3)).body.error).toMatch(/refund/);
    const half = holding(refundOf(paid, price / 2), rest);
    expect((await put(envelope(half), 3)).status).toBe(200);
  });

  it('takes an order taken over in part and cancelled in one save', async () => {
    await store(holding(paid, onItsWay));
    const taken = { refitOrderId: 'refit-1', takenOver: true };
    const both = holding(refundOf(paid, price / 2), {
      ...share,
      ...one,
      ...taken,
    });
    expect((await put(envelope(both), 2)).status).toBe(200);
  });

  it('refunds the rest of an unevenly split order to the C-bill', async () => {
    // A third of this price is rounded down, so the rest keeps a little more.
    const three = companyPartPrice(start, 'medium-laser', 3) + 1;
    const bought = ordered(three)(start);
    await store(holding(bought, { ...onItsWay, quantity: 3 }));
    const rest = three - Math.round(three / 3);
    const kept = { ...share, ...one };
    const more = holding(refundOf(bought, rest + 2), kept);
    expect((await put(envelope(more), 2)).body.error).toMatch(/refund/);
    const due = holding(refundOf(bought, rest), kept);
    expect((await put(envelope(due), 2)).status).toBe(200);
  });

  it('takes a spare that arrived for a refit and is given back', async () => {
    const taken = { refitOrderId: 'refit-1', takenOver: true };
    await store(holding(paid, { ...arrived, ...taken }));
    expect((await put(envelope(holding(paid, arrived)), 2)).status).toBe(200);
  });
});

it('refunds an order of an earlier save once', async () => {
  const start = base();
  const two = companyPartPrice(start, 'medium-laser', 2);
  await put(envelope(start), 0);
  const waiting = ordered(two)(start);
  expect((await put(envelope(waiting), 1)).status).toBe(200);
  const kept = {
    ...refunded(two)(waiting),
    shoppingList: waiting.shoppingList,
  };
  expect((await put(envelope(kept), 2)).body.error).toMatch(
    /refunded and kept/,
  );
  const cancelled = refunded(two)(waiting);
  expect((await put(envelope(cancelled), 2)).status).toBe(200);
  const twice = refunded(two)(cancelled);
  expect((await put(envelope(twice), 3)).status).toBe(403);
});

it('refunds two shares a refit gave back on one day, each id once', async () => {
  const start = base();
  const four = companyPartPrice(start, 'medium-laser', 4);
  const paid: ICampaign = {
    ...ordered(four)(start),
    shoppingList: {
      items: [
        { ...order('o-1'), quantity: 4, price: four, status: 'in_transit' },
      ],
    },
  };
  /** A refit takes one, is cancelled, and then that one is cancelled. */
  const oneCancelled = (campaign: ICampaign): ICampaign => {
    const list = campaign.shoppingList!;
    const lots = sparesOnTheWay(list).map((lot) => ({ ...lot, quantity: 1 }));
    const { items } = setAsideForRefit(list, lots, 'refit-1', campaign);
    const held = items.find(({ refitOrderId }) => refitOrderId)!;
    return {
      ...campaign,
      finances: refundOrder(campaign, {
        orderId: held.id,
        price: held.price!,
        description: 'Cancelled',
      }),
      shoppingList: { items: items.filter((one) => one !== held) },
    };
  };
  await put(envelope(start), 0);
  expect((await put(envelope(paid), 1)).status).toBe(200);
  const first = oneCancelled(paid);
  expect((await put(envelope(first), 2)).status).toBe(200);
  const second = oneCancelled(first);
  const { id } = first.finances.transactions.at(-1)!;
  const { transactions } = second.finances;
  const sameId = {
    ...second,
    finances: {
      ...second.finances,
      transactions: transactions.with(-1, { ...transactions.at(-1)!, id }),
    },
  };
  expect((await put(envelope(sameId), 3)).body.error).toMatch(
    /payment.*more than once/i,
  );
  expect((await put(envelope(second), 3)).status).toBe(200);
});

it('refunds the found part of an order, and never more than was paid', async () => {
  const start = base();
  const two = companyPartPrice(start, 'medium-laser', 2);
  await put(envelope(start), 0);
  const waiting = ordered(two)(start);
  await put(envelope(waiting), 1);
  // One of the two lasers was found and became a batch of its own.
  const batch = batchId('o-1', new Date('3025-02-01T00:00:00.000Z'), 0, 1);
  const half = refunded(two / 2, batch)(waiting);
  const tooMuch = refunded(two)(half);
  expect((await put(envelope(tooMuch), 2)).body.error).toMatch(/refund/);
  expect((await put(envelope(half), 2)).status).toBe(200);
  expect((await put(envelope(tooMuch), 3)).body.error).toMatch(/refund/);
  const rest = refunded(two / 2)(half);
  expect((await put(envelope(rest), 3)).status).toBe(200);
});

it.each([
  ['the row alone', false],
  ['the row and the journal', true],
])(
  'takes the experience of paid training with %s, or saves nothing',
  async (_what, journal) => {
    mockJournal = journal;
    const pilots = getPilotService();
    const created = pilots.createPilot({
      identity: { name: 'Mara Voss' },
      type: PilotType.Persistent,
      skills: { gunnery: 4, piloting: 5 },
      startingXp: 0,
    });
    const pilotId = created.id!;
    const plain = base();
    const start = {
      ...plain,
      options: { ...plain.options, trainingCostsMoney: true },
    };
    expect((await put(envelope(start), 0)).status).toBe(200);
    const trained = (price: number) => ({
      ...start,
      finances: recordTransaction(start.finances, {
        id: trainingTransactionId(
          { pilotId, skill: 'gunnery', rating: 3 },
          start.currentDate,
        ),
        type: TransactionType.Expense,
        amount: new Money(price),
        date: start.currentDate,
        description: 'Gunnery 3 training for Mara Voss',
      }),
    });
    const gunnery = () => pilots.getPilot(pilotId)?.skills.gunnery;
    const refused = async (price: number, reason: RegExp) => {
      const { status, body } = await put(envelope(trained(price)), 1);
      expect([status, body.code]).toEqual([403, 'MONEY_MISMATCH']);
      expect(body.error).toMatch(reason);
      expect(gunnery()).toBe(4);
    };

    await refused(1_999_999, /paid for in full/);
    // The money is there and the experience is not: neither is taken.
    await refused(2_000_000, /Insufficient XP/);
    getPilotRepository().addXp(pilotId, 1_000);
    const before = pilots.getPilot(pilotId)!.career!.xp;
    // Still version 1, so the refused saves stored nothing.
    expect((await put(envelope(trained(2_000_000)), 1)).status).toBe(200);
    expect(gunnery()).toBe(3);
    const after = pilots.getPilot(pilotId)!.career!.xp;
    expect(after).toBeLessThan(before);
    // The same save sent again is stale and trains nobody twice.
    expect((await put(envelope(trained(2_000_000)), 1)).status).toBe(409);
    expect(gunnery()).toBe(3);
    expect(pilots.getPilot(pilotId)!.career!.xp).toBe(after);
  },
);
