/**
 * Stores that restock themselves, and the roll that finds a part. Both run
 * through the live campaign store and its real day step.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { restockProcessor } from '@/lib/campaign/acquisition/autoLogistics';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

const START = 1_000_000;
const live = (): ICampaign => campaignStore().getState().campaign!;

function seed(
  options: Partial<ICampaign['options']>,
  updates: Partial<ICampaign> = {},
): void {
  const store = campaignStore();
  store.getState().createCampaign('Stores', 'mercenary');
  const root = live().forces.get(live().rootForceId)!;
  store
    .getState()
    .getForcesStore()!
    .getState()
    .addForce({ ...root, unitIds: ['unit-1'] });
  store.getState().updateCampaign({
    // A Sunday, so the next day is a Monday.
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    options: {
      ...live().options,
      payForMaintenance: false,
      payForSalaries: false,
      ...options,
    },
    finances: { transactions: [], balance: new Money(START) },
    unitMaxStates: {
      'unit-1': {
        unitId: 'unit-1',
        maxArmorPerLocation: { CT: 20, LT: 10 },
        maxStructurePerLocation: { CT: 10 },
        maxAmmoPerBin: { 'lt-1-ammo-lrm-20': 6 },
      },
    },
    ...updates,
  });
}

const orders = () =>
  (live().shoppingList?.items ?? []).map(({ partId, quantity, price }) => ({
    partId,
    quantity,
    price,
  }));

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

describe('restocking', () => {
  it('tops up armor and ammunition on Monday and pays once', async () => {
    seed({
      restockParts: true,
      restockArmorPercent: 50,
      restockAmmunitionPercent: 50,
    });
    expect(live().currentDate.getUTCDay()).toBe(0);
    for (let day = 0; day < 9; day += 1)
      await campaignStore().getState().advanceDay();
    expect(live().currentDate).toEqual(new Date('3025-01-11T00:00:00Z'));
    const expected = [
      { partId: 'standard-armor', quantity: 15, price: 15 * 625 },
      // A ton of LRM 20 costs 30,000 and holds 6 rounds.
      { partId: 'ammo-lt-1-ammo-lrm-20', quantity: 3, price: 15_000 },
    ];
    expect(orders()).toEqual(expected);
    expect(live().finances.transactions).toMatchObject(
      expected.map(({ price }) => ({
        type: TransactionType.PartPurchase,
        date: new Date('3025-01-03T00:00:00Z'),
        amount: new Money(price),
      })),
    );
    expect(live().finances.balance.amount).toBe(START - 15 * 625 - 15_000);
  });

  it('counts what is already in stores', async () => {
    seed(
      { restockParts: true },
      {
        partsInventory: [
          {
            inventoryId: 'spares',
            partId: 'standard-armor-pt',
            partName: 'Armor Points',
            quantity: 28,
            source: 'manual',
            acquiredAt: '3025-01-01T00:00:00.000Z',
          },
        ],
      },
    );
    for (let day = 0; day < 2; day += 1)
      await campaignStore().getState().advanceDay();
    expect(orders()[0]).toMatchObject({
      partId: 'standard-armor',
      quantity: 2,
    });
  });

  it('says what it cannot pay for and leaves the money alone', async () => {
    seed(
      { restockParts: true },
      {
        finances: { transactions: [], balance: new Money(8_000) },
        // A ton of LRM 5 costs 30,000 and holds 24 rounds.
        unitMaxStates: {
          'unit-1': {
            unitId: 'unit-1',
            maxArmorPerLocation: { CT: 20, LT: 10 },
            maxStructurePerLocation: { CT: 10 },
            maxAmmoPerBin: { 'lt-1-ammo-lrm-5': 6 },
          },
        },
      },
    );
    await campaignStore().getState().advanceDay();
    const { events } = restockProcessor.process(live(), live().currentDate);
    await campaignStore().getState().advanceDay();
    expect(orders()).toEqual([
      { partId: 'ammo-lt-1-ammo-lrm-5', quantity: 6, price: 7_500 },
    ]);
    expect(live().finances.balance.amount).toBe(500);
    expect(events.map(({ description }) => description)).toEqual([
      'Could not restock 30 Armor Points. This costs 18,750 C-bills and the campaign has 8,000.',
      'Ordered 6 LRM 5 Ammo, Left Torso for stores',
    ]);
  });

  it('orders nothing while the option is off', async () => {
    seed({});
    for (let day = 0; day < 9; day += 1)
      await campaignStore().getState().advanceDay();
    expect(orders()).toEqual([]);
  });
});

it('a part is harder to find where the option counts the planet', async () => {
  // Money still in hand after 100 orders of 10,000, so none is refused.
  seed(
    { useAcquisitionSystem: true },
    { finances: { transactions: [], balance: new Money(3_000_000) } },
  );
  const found = async (planetAffectsParts: boolean) => {
    const store = campaignStore().getState();
    store.updateCampaign({
      currentDate: new Date('3025-01-02T00:00:00.000Z'),
      shoppingList: { items: [] },
      options: {
        ...live().options,
        planetAffectsParts,
        // This planet alone; others in reach would add chances.
        partSearchJumps: 0,
      },
    });
    for (let one = 0; one < 100; one += 1)
      addAcquisitionRequest({
        partName: `Part ${one}`,
        quantity: 1,
        availability: AvailabilityRating.C,
        isConsumable: false,
      });
    await store.advanceDay();
    const items = live().shoppingList?.items ?? [];
    expect(items).toHaveLength(100);
    return items.filter(({ status }) => status !== 'pending').length;
  };
  // Both runs roll the same dice, needing 6 and then 8.
  const without = await found(false);
  expect(await found(true)).toBeLessThan(without);
});
