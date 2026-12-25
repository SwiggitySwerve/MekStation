/** Finding an offer among many: search, seller, unit type, price, funds. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import {
  UnitMarketRarity,
  UnitMarketType,
  type IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';

import { UnitOfferList } from '../UnitOfferList';

const idOf = (wanted: 'mech' | 'vehicle' | 'infantry'): string =>
  UNIT_MARKET_DESIGNS.find(({ kind }) => kind === wanted)!.id;

const offer = (
  unitName: string,
  unitId: string,
  marketType: UnitMarketType,
  baseCost: number,
): IUnitMarketOffer => ({
  id: unitName,
  unitId,
  unitName,
  marketType,
  baseCost,
  rarity: UnitMarketRarity.COMMON,
  quality: 'C',
  pricePercent: 100,
  expirationDate: '3025-06-30',
});

const offers = [
  offer('Atlas AS7-D', idOf('mech'), UnitMarketType.OPEN, 9000),
  offer('Locust LCT-1V', idOf('mech'), UnitMarketType.FACTORY, 1500),
  offer('Scorpion Tank', idOf('vehicle'), UnitMarketType.OPEN, 700),
  offer('Foot Platoon', idOf('infantry'), UnitMarketType.FACTORY, 1500),
];

const show = () =>
  render(
    <UnitOfferList
      offers={offers}
      balance={2000}
      held={false}
      onBuy={jest.fn()}
    />,
  );
const names = () =>
  screen.queryAllByRole('heading', { level: 3 }).map((row) => row.textContent);
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('finds units by the words of their name, in any order', () => {
  show();
  expect(screen.getByText('4 for sale')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Search units for sale'), {
    target: { value: 'as7 atl' },
  });
  expect(names()).toEqual(['Atlas AS7-D']);
  expect(screen.getByText('1 of 4 for sale')).toBeVisible();
});

it('filters by seller, unit type and funds together, and clears them', () => {
  show();
  choose('Filter by seller', UnitMarketType.FACTORY);
  expect(names()).toEqual(['Locust LCT-1V', 'Foot Platoon']);
  choose('Filter by unit type', 'mech');
  expect(names()).toEqual(['Locust LCT-1V']);
  choose('Filter by seller', '');
  expect(names()).toEqual(['Atlas AS7-D', 'Locust LCT-1V']);
  fireEvent.click(screen.getByRole('switch', { name: 'Affordable' }));
  expect(names()).toEqual(['Locust LCT-1V']);
  expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent(
    '(2)',
  );
  choose('Filter by unit type', 'infantry');
  choose('Filter by seller', UnitMarketType.OPEN);
  expect(names()).toEqual([]);
  expect(screen.getByText('No units match (4 for sale)')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(names()).toHaveLength(4);
});

it('sorts by price and offers only the sellers and types there are', () => {
  show();
  choose('Sort offers', 'low');
  expect(names()).toEqual([
    'Scorpion Tank',
    'Locust LCT-1V',
    'Foot Platoon',
    'Atlas AS7-D',
  ]);
  choose('Sort offers', 'high');
  expect(names()[0]).toBe('Atlas AS7-D');
  expect(
    Array.from(
      screen.getByLabelText<HTMLSelectElement>('Filter by seller').options,
      ({ text }) => text,
    ),
  ).toEqual(['All Sellers', 'Open Market', 'Factory']);
  expect(
    Array.from(
      screen.getByLabelText<HTMLSelectElement>('Filter by unit type').options,
      ({ text }) => text,
    ),
  ).toEqual(['All Unit Types', 'BattleMech', 'Vehicle', 'Infantry']);
});

it('says when the offer ends', () => {
  show();
  expect(
    screen.getAllByText(`Offer Ends ${formatCampaignDate('3025-06-30')}`),
  ).toHaveLength(4);
});
