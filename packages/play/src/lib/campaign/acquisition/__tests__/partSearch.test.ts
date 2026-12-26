/**
 * A roll for each unit of an order. MekHQ e7adc2c6f Campaign.java
 * goShoppingStandard and goShoppingByPlanet. Orders of an older save keep one
 * roll for the whole order.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { searchForParts } from '../partSearch';
import { createAcquisitionRequest } from '../shoppingList';
import { supplyPlanets } from '../supplyPlanets';

jest.mock('../supplyPlanets', () => ({ supplyPlanets: jest.fn() }));

const DATE = new Date('3025-01-02T00:00:00.000Z');

/** Three medium lasers paid 120,000 C-bills. */
const order = (
  extra: Partial<IAcquisitionRequest> = {},
): IAcquisitionRequest => ({
  id: 'a',
  partId: 'medium-laser',
  partName: 'Laser',
  quantity: 3,
  price: 120_000,
  availability: AvailabilityRating.D,
  isConsumable: false,
  status: 'pending',
  attempts: 0,
  rollPerItem: true,
  ...extra,
});

/** A Regular technician needs 6, availability D takes 1 off. */
const ANN = {
  pilotName: 'Ann',
  experienceLevel: MarketExperienceLevel.REGULAR,
  primaryRole: CampaignPersonnelRole.TECH,
  status: CampaignPilotStatus.Active,
} as ICampaignRosterEntry;

/** `dice` gives each pair of dice in turn: true shows 12, false shows 2. */
function search(
  options: Partial<ICampaignOptions>,
  dice: readonly boolean[],
  request = order(),
) {
  const faces = dice.flatMap((found) => (found ? [0.99, 0.99] : [0, 0]));
  let next = 0;
  // Every die after the rolls, for delivery times, shows 1.
  const random = () => faces[next++] ?? 0;
  const base = createCampaign('Search Co.', 'davion');
  const result = searchForParts(
    {
      ...base,
      currentDate: DATE,
      options: {
        ...base.options,
        useAcquisitionSystem: true,
        partSearchSkill: 'anyTech',
        ...options,
      },
    },
    { items: [request] },
    [request],
    DATE,
    random,
    [ANN],
    () => random,
  );
  return {
    items: result.updatedList.items.map(
      ({ status, quantity, price, attempts, splitFrom }) => ({
        status,
        quantity,
        price,
        attempts,
        splitFrom,
      }),
    ),
    ids: result.updatedList.items.map(({ id }) => id),
    text: result.events.map((event) => event.description),
  };
}

it('marks a new order to be rolled for unit by unit', () => {
  expect(createAcquisitionRequest(order()).rollPerItem).toBe(true);
});

it('ships what was found and keeps the rest waiting, sharing the price', () => {
  const { items, ids, text } = search({}, [true, true, false]);
  expect(items).toEqual([
    { status: 'pending', quantity: 1, price: 40_000, attempts: 1 },
    {
      status: 'in_transit',
      quantity: 2,
      price: 80_000,
      attempts: 1,
      splitFrom: 'a',
    },
  ]);
  expect(new Set(ids).size).toBe(2);
  expect(text).toEqual([
    'Acquisition successful: Laser (2x), arrives 3025-03-02. Ann rolled 12, 12, needed 5.',
    'Acquisition failed: Laser (1x). Ann rolled 2, needed 5.',
  ]);
});

it('keeps the order itself when every unit is found', () => {
  const { items, ids } = search({}, [true, true, true]);
  expect(ids).toEqual(['a']);
  expect(items[0]).toMatchObject({
    status: 'in_transit',
    quantity: 3,
    price: 120_000,
  });
});

it('spends a search for each unit and leaves the rest for tomorrow', () => {
  const { items } = search({ maxAcquisitions: 2 }, [true, true]);
  expect(
    items.map(({ status, quantity, attempts }) => [status, quantity, attempts]),
  ).toEqual([
    ['pending', 1, 0],
    ['in_transit', 2, 1],
  ]);
  expect(search({ maxAcquisitions: 2 }, [true, true]).text).toHaveLength(1);
});

it('rolls once for the whole of an order from an older save', () => {
  const older = order({ rollPerItem: undefined });
  expect(search({ maxAcquisitions: 1 }, [true], older).items).toEqual([
    { status: 'in_transit', quantity: 3, price: 120_000, attempts: 1 },
  ]);
});

// MekHQ buys armor and ammunition by the ton, one roll each.
it.each([
  ['standard-armor', 40, [16, 24]],
  ['ammo-lt-1-ammo-lrm-20', 12, [6, 6]],
  ['ammo-stores-0-ammo-lrm-20', 9, [6, 3]],
])('rolls for %s once per ton', (partId, quantity, [got, left]) => {
  const bulk = order({ partId, quantity, price: undefined });
  expect(
    search({}, [true, false], bulk).items.map((item) => item.quantity),
  ).toEqual([left, got]);
});

it.each(['internal-structure-lt', 'replacement-trooper'])(
  'rolls once for all the %s asked for',
  (partId) => {
    const whole = order({ partId, quantity: 7, price: undefined });
    expect(search({ maxAcquisitions: 1 }, [true], whole).items).toMatchObject([
      { status: 'in_transit', quantity: 7 },
    ]);
  },
);

describe('on planets', () => {
  const planet = (name: string) => ({
    systemId: name.toLowerCase(),
    name,
    jumps: 0,
    modifiers: () => [],
    deliveryDays: () => 20,
  });
  const options = { planetAffectsParts: true, partSearchJumps: 1 } as const;

  beforeEach(() => {
    jest
      .mocked(supplyPlanets)
      .mockReturnValue([planet('Home'), planet('Galatea')]);
  });

  it('rolls to find a seller, then for each unit bought', () => {
    // Home: no seller. Galatea: a seller, then three buys.
    const { items } = search({ ...options, maxAcquisitions: 3 }, [
      false,
      true,
      true,
      true,
      true,
    ]);
    // Finding a seller spends no search, so all three can still be bought.
    expect(items).toEqual([
      { status: 'in_transit', quantity: 3, price: 120_000, attempts: 1 },
    ]);
  });

  it('buys nothing when the seller is found and the buy fails', () => {
    const { items } = search(options, [true, false, false]);
    expect(items).toEqual([
      { status: 'pending', quantity: 3, price: 120_000, attempts: 1 },
    ]);
  });

  it('looks on for the rest at the next planet', () => {
    // Home: seller, one bought, one missed. Galatea: seller, two bought.
    const { items, text } = search(options, [
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
    expect(
      items.map(({ status, quantity, price }) => [status, quantity, price]),
    ).toEqual([
      ['in_transit', 2, 80_000],
      ['in_transit', 1, 40_000],
    ]);
    expect(text).toEqual([
      'Acquisition successful: Laser (1x), arrives 3025-01-22. Found on Home. Ann rolled 12, needed 5.',
      'Acquisition successful: Laser (2x), arrives 3025-01-22. Found on Galatea. Ann rolled 12, 12, needed 5.',
    ]);
  });
});
