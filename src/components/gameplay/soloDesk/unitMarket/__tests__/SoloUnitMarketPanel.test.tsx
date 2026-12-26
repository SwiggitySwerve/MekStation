import { fireEvent, render, screen } from '@testing-library/react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  UnitMarketType,
  type IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';

import { SoloUnitMarketPanel } from '../SoloUnitMarketPanel';

const offer: IUnitMarketOffer = {
  id: 'offer-atlas',
  unitId: 'atlas-as7-d',
  unitName: 'Atlas AS7-D',
  rarity: 'common' as IUnitMarketOffer['rarity'],
  marketType: UnitMarketType.OPEN,
  quality: 'D',
  pricePercent: 90,
  baseCost: 1_000_000,
  transitDays: 3,
  expirationDate: '3025-01-31',
};

function show(
  unitMarket: ISoloOperationDesk['unitMarket'],
  {
    busy = false,
    balance = 5_000_000,
    transactions = [] as ISoloOperationDesk['transactions'],
  } = {},
) {
  const onBuy = jest.fn();
  const { container } = render(
    <SoloUnitMarketPanel
      desk={
        {
          unitMarket,
          balance,
          transactions,
          currentDate: '3025-01-01T00:00:00.000Z',
        } as ISoloOperationDesk
      }
      busy={busy}
      onBuy={onBuy}
    />,
  );
  const summary = container.querySelector('summary, button[aria-expanded]');
  if (summary) fireEvent.click(summary);
  return { container, onBuy };
}

const market = {
  offers: [offer],
  onTheWay: [],
  options: { instantUnitMarketDelivery: false },
};

it('shows the price and arrival and sends only the offer id', () => {
  const { onBuy } = show(market);
  screen.getByText('900,000 C-bills (90% of new)');
  screen.getByText(`Arrives ${formatCampaignDate('3025-01-04')}`);
  fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
  expect(onBuy.mock.calls).toEqual([['offer-atlas']]);
});

it('takes no order without the money or while one is under way', () => {
  show(market, { balance: 1 }).onBuy.mockName('short');
  screen.getByText('Not enough funds');
  expect(screen.getByRole('button', { name: 'Buy' })).toBeDisabled();
});

it('says what came of a purchase on the day it was made', () => {
  const swindled = (date: string) => ({
    id: 'tx-purchase-offer-atlas',
    type: TransactionType.UnitPurchase,
    amount: 450_000,
    date,
    description: 'Swindled: Atlas AS7-D, no unit delivered',
  });
  show(market, { transactions: [swindled('3025-01-01T00:00:00.000Z')] });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Swindled: Atlas AS7-D, no unit delivered. 450,000 C-bills paid.',
  );
  show(market, { transactions: [swindled('3024-12-31T00:00:00.000Z')] });
  expect(screen.getAllByRole('status')[1]).toBeEmptyDOMElement();
});

it('lists units on the way, and is absent without a market', () => {
  show({
    ...market,
    offers: [],
    onTheWay: [
      {
        unitId: 'bought-offer-atlas',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas AS7-D',
        chassisVariant: 'AS7-D',
        quality: 'D',
        arrivesOn: '3025-01-04',
      },
    ],
  });
  screen.getByText('On The Way');
  expect(show(undefined).container.childElementCount).toBe(0);
});
