/**
 * A bought unit that takes days to arrive, through the live campaign and
 * roster stores. Only server reads and saves are replaced.
 */
import { act, render, renderHook, screen } from '@testing-library/react';

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { generateUnitOffers } from '@/lib/campaign/markets/unitMarket';
import {
  deserializeCampaignBody,
  serializeCampaign as serializeServerBody,
} from '@/lib/campaign/persistence/serializeCampaign';
import UnitMarketPage from '@/pages/gameplay/campaigns/[id]/unit-market';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { deliverDueUnits } from '@/stores/campaign/unitDeliveryActions';
import { buyUnit } from '@/stores/campaign/unitMarketActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  deserializeCampaign,
  serializeCampaign,
} from '@/stores/campaign/useCampaignStore.persistence';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return { campaign: store().campaign, store, isClient: true };
  },
  useCampaignLoadStatus: () => ({}),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  CampaignCommandBody: ({ children }: React.PropsWithChildren) => children,
}));

const START = 5_000_000;
const PRICE = 1_663_640;
const UNIT = 'bought-umo-1';

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const get = () => campaignStore().getState();
const inForces = () =>
  Array.from(live().forces.values()).flatMap(({ unitIds }) => unitIds);
const onRoster = () => roster().units.map(({ unitId }) => unitId);
const delivered = () =>
  get().activityLog.filter(
    ({ campaignId, message }) =>
      campaignId === live().id && message === 'Delivered: Locust LCT-1V',
  );
let save: jest.SpyInstance;

/** A company with one Locust on offer that takes three days to arrive. */
function seed(options: Partial<ICampaignOptions> = {}): void {
  const id = get().createCampaign('Delivery', 'mercenary');
  roster().initRoster(id);
  get().updateCampaign({
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    finances: { transactions: [], balance: new Money(START) },
    options: { ...live().options, ...options },
    unitMarket: [
      {
        id: 'umo-1',
        unitId: 'locust-lct-1v',
        unitName: 'Locust LCT-1V',
        rarity: UnitMarketRarity.UNCOMMON,
        marketType: UnitMarketType.OPEN,
        quality: 'C',
        pricePercent: 110,
        baseCost: 1_512_400,
        expirationDate: '3025-01-31',
        transitDays: 3,
      },
    ],
  } as Partial<ICampaignWithCommand>);
}

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  save = jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockResolvedValue({ status: 'saved' } as never);
  global.fetch = jest.fn().mockRejectedValue(new Error('no server'));
});
afterEach(() => {
  uninstallCampaignPersistenceWiring();
  jest.restoreAllMocks();
});

it('pays at once and enrols the unit on its arrival day, once', async () => {
  seed();
  expect(await buyUnit('umo-1')).toEqual({ applied: true });
  expect(live().finances.balance.amount).toBe(START - PRICE);
  expect(live().unitMarket).toEqual([]);
  expect(live().unitDeliveries).toEqual([
    expect.objectContaining({ unitId: UNIT, arrivesOn: '3025-01-05' }),
  ]);
  expect(onRoster()).toEqual([]);
  expect(inForces()).toEqual([]);
  expect(live().unitMaintenance?.[UNIT]).toBeUndefined();

  await get().advanceDay();
  await get().advanceDay();
  expect(onRoster()).toEqual([]);

  await get().advanceDay();
  expect(onRoster()).toEqual([UNIT]);
  expect(inForces()).toEqual([UNIT]);
  expect(live().unitMaintenance?.[UNIT]?.quality).toBe('C');
  expect(live().unitDeliveries).toEqual([]);
  expect(delivered()).toHaveLength(1);

  await deliverDueUnits(get);
  await get().advanceDay();
  expect(onRoster()).toEqual([UNIT]);
  expect(inForces()).toEqual([UNIT]);
  expect(delivered()).toHaveLength(1);
  expect(
    live().finances.transactions.filter(({ id }) => id.includes('umo-1')),
  ).toHaveLength(1);
});

it('keeps a delivery whose save fails and enrols it on the next try', async () => {
  seed();
  await buyUnit('umo-1');
  save.mockResolvedValue({ status: 'error', errorMessage: 'No connection' });
  await get().advanceDays(3);
  expect(onRoster()).toEqual([]);
  expect(inForces()).toEqual([]);
  expect(live().unitDeliveries).toHaveLength(1);

  save.mockResolvedValue({ status: 'saved' } as never);
  await Promise.all([deliverDueUnits(get), deliverDueUnits(get)]);
  expect(onRoster()).toEqual([UNIT]);
  expect(inForces()).toEqual([UNIT]);
  expect(live().unitDeliveries).toEqual([]);
  expect(delivered()).toHaveLength(1);
});

async function readWithDueDelivery(routeId: string): Promise<void> {
  const read = Promise.withResolvers<boolean>();
  const load = jest
    .spyOn(useCampaignPersistenceStore.getState(), 'loadCampaign')
    .mockReturnValue(read.promise);
  const { useCampaignRouteLoader } = jest.requireActual<
    typeof import('@/pages-modules/gameplay/campaigns/campaignPageShell')
  >('@/pages-modules/gameplay/campaigns/campaignPageShell');
  const router = {
    asPath: `/gameplay/campaigns/${routeId}`,
    query: { id: routeId },
  };
  renderHook(() =>
    useCampaignRouteLoader({
      campaign: live(),
      rehydratedCampaignId: live().id,
      isClient: true,
      router,
    }),
  );
  expect(load).toHaveBeenCalledWith(routeId);
  expect(onRoster()).toEqual([]);
  await act(async () => read.resolve(true));
}

describe('a delivery due when a campaign opens', () => {
  beforeEach(async () => {
    seed();
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    get().updateCampaign({ currentDate: new Date('3025-01-05T00:00:00.000Z') });
    expect(live().unitDeliveries).toHaveLength(1);
    // A new page validates its browser copy before enrolling arrivals.
    useCampaignPersistenceStore.getState().reset();
    save.mockClear();
  });

  it('enrols a delivery that is still due once the campaign is read', async () => {
    await readWithDueDelivery(live().id);
    expect(onRoster()).toEqual([UNIT]);
    expect(inForces()).toEqual([UNIT]);
    expect(live().unitDeliveries).toEqual([]);
    expect(delivered()).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a late campaign read leaves another campaign’s due delivery untouched', async () => {
    const open = live();
    await readWithDueDelivery('previous-campaign');
    expect(live()).toBe(open);
    expect(onRoster()).toEqual([]);
    expect(inForces()).toEqual([]);
    expect(delivered()).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });
});

it('keeps a delivery through both kinds of saved record', async () => {
  seed();
  await buyUnit('umo-1');
  const expected = live().unitDeliveries;
  const body = JSON.parse(JSON.stringify(serializeServerBody(live())));
  expect(
    (deserializeCampaignBody(body) as ICampaignWithCommand).unitDeliveries,
  ).toEqual(expected);
  const stored = JSON.parse(JSON.stringify(serializeCampaign(live())));
  expect(
    (deserializeCampaign(stored) as ICampaignWithCommand).unitDeliveries,
  ).toEqual(expected);
});

it('gives the unit at once in a save without the delivery option', async () => {
  seed({ instantUnitMarketDelivery: undefined });
  await buyUnit('umo-1');
  expect(onRoster()).toEqual([UNIT]);
  expect(live().unitDeliveries).toBeUndefined();
});

it('takes no money and writes no entry where units are not paid for', async () => {
  seed({ payForUnits: false });
  get().updateCampaign({
    finances: { transactions: [], balance: new Money(-10) },
  });
  expect(await buyUnit('umo-1')).toEqual({ applied: true });
  expect(live().finances.balance.amount).toBe(-10);
  expect(live().finances.transactions).toEqual([]);
  expect(live().unitDeliveries).toHaveLength(1);
});

it('shows the arrival date before buying and lists the unit on the way', async () => {
  seed();
  const page = render(<UnitMarketPage />);
  expect(screen.getByTestId('unit-offer-umo-1')).toHaveTextContent(
    `Arrives ${formatCampaignDate('3025-01-05')}`,
  );
  await act(async () => {
    await buyUnit('umo-1');
  });
  page.rerender(<UnitMarketPage />);
  const waiting = screen.getByTestId(`unit-delivery-${UNIT}`);
  expect(waiting).toHaveTextContent('Locust LCT-1V');
  expect(waiting).toHaveTextContent(formatCampaignDate('3025-01-05'));
});

it('rolls a delivery time with each offer, the same for the same day', () => {
  seed({ instantUnitMarketDelivery: false, unitMarketMethod: 'atb_monthly' });
  const offers = generateUnitOffers(live(), () => 0.9);
  expect(offers.length).toBeGreaterThan(0);
  for (const offer of offers)
    expect(offer.transitDays).toEqual(
      offer.marketType === UnitMarketType.EMPLOYER
        ? undefined
        : expect.any(Number),
    );
  expect(generateUnitOffers(live(), () => 0.9)).toEqual(offers);
  seed({ instantUnitMarketDelivery: true });
  expect(
    generateUnitOffers(live(), () => 0.9).some((offer) => offer.transitDays),
  ).toBe(false);
});
