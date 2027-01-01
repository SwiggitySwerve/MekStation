import type { ICampaign } from '@/types/campaign/Campaign';

import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';

import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '../campaignCommandActions';
import { syncCampaignPilotRecords } from '../campaignPilotRecords';
import { hireFromMarket, saveTrade } from '../saveTrade';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { acknowledgeTradeSave } from './acknowledgeTradeSave.test-helpers';

jest.mock('../campaignPilotRecords', () => ({
  syncCampaignPilotRecords: jest.fn(),
}));

const order = () =>
  addAcquisitionRequest({
    partName: 'Medium Laser',
    quantity: 1,
    availability: AvailabilityRating.C,
    isConsumable: false,
  });

const refused = {
  status: 'error',
  errorMessage: 'A recruit was not paid for in full.',
};
const saveCampaign = jest.fn();
const campaign = () => useCampaignStore().getState().campaign as ICampaign;

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  const store = useCampaignStore().getState();
  store.createCampaign('Trades', 'mercenary', { startingFunds: 1_000_000 });
  store.updateCampaign({
    personnelMarket: SAMPLE_CANDIDATES,
  } as Partial<ICampaign>);
  useCampaignRosterStore.setState({ campaignId: campaign().id, pilots: [] });
  saveCampaign.mockImplementation(acknowledgeTradeSave);
  useCampaignPersistenceStore.setState({ dirty: false, saveCampaign });
});

it('takes back a hire, an order and a refund the server refuses', async () => {
  expect((await saveTrade(order)).applied).toBe(true);
  const [{ id }] = campaign().shoppingList!.items;
  const before = campaign();
  const { pilots } = useCampaignRosterStore.getState();

  for (const trade of [
    () => hireFromMarket(SAMPLE_CANDIDATES[0].id),
    () => saveTrade(order),
    () => saveTrade(() => removeAcquisitionRequest(id)),
  ]) {
    useCampaignPersistenceStore.setState({ dirty: false });
    saveCampaign.mockResolvedValueOnce(refused);
    expect(await trade()).toEqual({
      applied: false,
      reason: refused.errorMessage,
    });
    expect(campaign()).toBe(before);
    expect(useCampaignRosterStore.getState().pilots).toEqual(pilots);
  }
  expect(syncCampaignPilotRecords).not.toHaveBeenCalled();
});

it('logs a hire only once the save stands', async () => {
  const hires = () =>
    useCampaignStore()
      .getState()
      .activityLog.filter(({ category }) => category === 'personnel');
  saveCampaign.mockResolvedValueOnce(refused);
  expect((await hireFromMarket(SAMPLE_CANDIDATES[0].id)).applied).toBe(false);
  expect(hires()).toEqual([]);

  expect((await hireFromMarket(SAMPLE_CANDIDATES[0].id)).applied).toBe(true);
  expect(hires()).toHaveLength(1);
});

it.each([
  ['on the server', false],
  ['only in this browser', true],
])(
  'takes back a trade that does not fit in the browser storage: a campaign %s',
  async (_where, legacyUnadopted) => {
    expect((await saveTrade(order)).applied).toBe(true);
    const [{ id }] = campaign().shoppingList!.items;
    const before = campaign();
    const { pilots } = useCampaignRosterStore.getState();
    const stored = localStorage.getItem('campaign-store');
    saveCampaign.mockClear();

    for (const trade of [
      () => hireFromMarket(SAMPLE_CANDIDATES[0].id),
      () => saveTrade(order),
      () => saveTrade(() => removeAcquisitionRequest(id)),
    ]) {
      useCampaignPersistenceStore.setState({ dirty: false, legacyUnadopted });
      const write = Storage.prototype.setItem;
      const full = jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(function (this: Storage, key, value) {
          if (key === 'campaign-store')
            throw new DOMException('exceeded the quota', 'QuotaExceededError');
          write.call(this, key, value);
        });
      const result = await trade();
      full.mockRestore();
      expect(result).toEqual({
        applied: false,
        reason: "this browser's storage is full",
      });
      expect(campaign()).toBe(before);
      expect(useCampaignRosterStore.getState().pilots).toEqual(pilots);
      expect(localStorage.getItem('campaign-store')).toBe(stored);
    }
    expect(saveCampaign).not.toHaveBeenCalled();
  },
);

it('saves an open change before the trade, and trades nothing if that fails', async () => {
  useCampaignPersistenceStore.setState({ dirty: true });
  let ordersAtFirstSave = -1;
  saveCampaign.mockImplementationOnce(async () => {
    ordersAtFirstSave = campaign().shoppingList?.items.length ?? 0;
    return acknowledgeTradeSave();
  });
  expect((await saveTrade(order)).applied).toBe(true);
  expect(ordersAtFirstSave).toBe(0);
  expect(saveCampaign).toHaveBeenCalledTimes(2);

  useCampaignPersistenceStore.setState({ dirty: true });
  saveCampaign.mockResolvedValueOnce(refused);
  expect((await saveTrade(order)).applied).toBe(false);
  expect(campaign().shoppingList!.items).toHaveLength(1);
});

it('holds back an order if the successful save did not cover a newer edit', async () => {
  useCampaignPersistenceStore.setState({ dirty: true });
  saveCampaign.mockImplementationOnce(async () => {
    useCampaignStore().getState().updateCampaign({ name: 'Newer change' });
    useCampaignPersistenceStore.getState().markDirty();
    return { status: 'saved' };
  });
  const trade = jest.fn(order);
  expect(await saveTrade(trade)).toEqual({
    applied: false,
    reason: expect.stringMatching(/changed.*try again/i),
  });
  expect(trade).not.toHaveBeenCalled();
  expect(saveCampaign).toHaveBeenCalledTimes(1);
  expect(campaign().name).toBe('Newer change');
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);

  expect((await saveTrade(trade)).applied).toBe(true);
  expect(trade).toHaveBeenCalledTimes(1);
  expect(campaign().shoppingList!.items).toHaveLength(1);
});

it('keeps what changed while the refused trade was being saved', async () => {
  saveCampaign.mockImplementationOnce(async () => {
    useCampaignStore().getState().updateCampaign({ name: 'Renamed' });
    return refused;
  });
  expect((await saveTrade(order)).applied).toBe(false);
  expect(campaign().name).toBe('Renamed');
});

it('trades in a campaign that is only in this browser', async () => {
  saveCampaign.mockResolvedValue({ status: 'skipped' });
  useCampaignPersistenceStore.setState({ legacyUnadopted: true, dirty: true });
  expect((await saveTrade(order)).applied).toBe(true);
  expect(campaign().shoppingList!.items).toHaveLength(1);
});
