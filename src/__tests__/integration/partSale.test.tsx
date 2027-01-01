/** Selling parts from stores through the page's own panel and live store. */
import { fireEvent, render, screen } from '@testing-library/react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { PartsStoresPanel } from '@/components/campaign/command/PartsStoresPanel';
import {
  partSalePrice,
  partSaleRefusal,
  storedParts,
} from '@/lib/campaign/markets/partSale';
import { orderedPartPrice } from '@/lib/campaign/repair/supplyPrice';
import { acknowledgeTradeSave } from '@/stores/campaign/__tests__/acknowledgeTradeSave.test-helpers';
import { sellParts } from '@/stores/campaign/partSaleActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';

const live = (): ICampaign => campaignStore().getState().campaign!;

const lot = (
  inventoryId: string,
  quantity: number,
  more: Partial<IPartsInventoryItem> = {},
): IPartsInventoryItem => ({
  inventoryId,
  partId: 'Medium Laser',
  partName: 'Medium Laser',
  quantity,
  source: 'acquisition',
  acquiredAt: '3025-01-01T00:00:00.000Z',
  ...more,
});

const repair = (quantity: number): IRepairTicket => ({
  ticketId: 'ticket-1',
  unitId: 'unit-1',
  kind: 'component',
  componentName: 'Medium Laser',
  expectedHours: 4,
  partsRequired: [{ partId: 'Medium Laser', quantity, matched: false }],
  source: 'combat',
  matchId: null,
  createdAt: '3025-01-01T00:00:00.000Z',
  status: 'queued',
});

function stock(
  partsInventory: readonly IPartsInventoryItem[],
  updates: Partial<ICampaign> = {},
): void {
  campaignStore()
    .getState()
    .updateCampaign({
      partsInventory,
      finances: { transactions: [], balance: new Money(0) },
      ...updates,
    });
}

beforeEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  const id = campaignStore().getState().createCampaign('Stores', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockImplementation(acknowledgeTradeSave);
});

afterEach(() => {
  jest.restoreAllMocks();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('pays the used price once and takes the parts from stores', async () => {
  stock([lot('a', 1), lot('b', 3, { quality: 'F' })]);
  // Order price 40,000; half for standard quality, nine tenths for the best.
  expect(orderedPartPrice(live().options, 'Medium Laser', 1)).toBe(40_000);
  expect(await sellParts('medium-laser', 2)).toEqual({ applied: true });
  expect(live().finances.balance.amount).toBe(56_000);
  expect(live().partsInventory).toEqual([lot('b', 2, { quality: 'F' })]);
  expect(live().finances.transactions).toEqual([
    expect.objectContaining({ description: 'Sold 2 Medium Laser' }),
  ]);
  expect(await sellParts('medium-laser', 2)).toEqual({ applied: true });
  expect(live().finances.balance.amount).toBe(128_000);
  expect(await sellParts('medium-laser', 1)).toMatchObject({ applied: false });
  expect(live().finances.transactions).toHaveLength(2);
});

it('takes a sale back when it cannot be saved', async () => {
  stock([lot('a', 1)]);
  const before = live();
  jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockImplementation(async () =>
      live() === before
        ? ({ status: 'saved' } as never)
        : { status: 'error', errorMessage: 'Refused' },
    );
  expect(await sellParts('medium-laser', 1)).toEqual({
    applied: false,
    reason: 'Refused',
  });
  expect(live().finances.balance.amount).toBe(0);
  expect(live().partsInventory).toHaveLength(1);
});

it('never pays more than an order costs', () => {
  stock([lot('a', 1, { quality: 'F' })], {
    options: { ...live().options, usedPriceQualityF: 10 },
  });
  expect(partSalePrice(live(), 'medium-laser', 1)).toBe(40_000);
});

it.each([
  [
    'parts an open repair needs',
    { repairQueue: [repair(3)] },
    2,
    /repairs need 3/,
  ],
  ['more than there are', {}, 5, /Only 4/],
  ['half a part', {}, 0.5, /one part or more/],
  [
    'in co-op as a guest',
    { coopSession: createGuestCoopSession('s', 'ROOM') },
    1,
    /./,
  ],
])('refuses %s', async (_what, updates, quantity, reason) => {
  stock([lot('a', 4)], updates);
  const before = live();
  expect(await sellParts('medium-laser', quantity)).toEqual({
    applied: false,
    reason: expect.stringMatching(reason),
  });
  expect(live()).toBe(before);
});

it('refuses parts that cost nothing to order', async () => {
  stock([lot('a', 4)], {
    options: { ...live().options, payForRepairs: false },
  });
  expect(await sellParts('medium-laser', 1)).toMatchObject({
    applied: false,
    reason: expect.stringMatching(/costs nothing/),
  });
});

it('shows the price before the sale and what repairs keep back', async () => {
  stock([lot('a', 4)], { repairQueue: [repair(1)] });
  function Stores(): React.ReactElement {
    const campaign = useStore(campaignStore(), (state) => state.campaign)!;
    return (
      <PartsStoresPanel
        parts={storedParts(campaign)}
        priceOf={(id, n) => partSalePrice(campaign, id, n)}
        refusalFor={(id, n) => partSaleRefusal(campaign, id, n, false)}
        onSell={(id, n) => void sellParts(id, n)}
      />
    );
  }
  render(<Stores />);
  expect(screen.getByText(/For Repairs: 1/)).toBeInTheDocument();
  const quantity = screen.getByLabelText('Quantity of Medium Laser to sell');
  fireEvent.change(quantity, { target: { value: '4' } });
  const sell = screen.getByRole('button', { name: 'Sell Medium Laser' });
  expect(sell).toBeDisabled();
  fireEvent.change(quantity, { target: { value: '3' } });
  expect(screen.getByText(/Sells for .*60,000/)).toBeInTheDocument();
  fireEvent.click(sell);
  await screen.findByText(/In Stores: 1/);
  expect(live().finances.balance.amount).toBe(60_000);
  expect(screen.getByText(/In Stores: 1/)).toBeInTheDocument();
});
