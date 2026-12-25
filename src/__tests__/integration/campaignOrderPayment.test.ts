/**
 * Ordered parts and refits are paid for when they are ordered. Uses the live
 * campaign store, its actions and the day processors.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createAcquisitionProcessor } from '@/lib/campaign/processors/acquisitionProcessor';
import { partsNeeded } from '@/lib/campaign/repair/partsNeeded';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

const acquisitionProcessor = createAcquisitionProcessor();

const START = 100_000;
const live = (): ICampaign => campaignStore().getState().campaign!;
const funds = (): number => live().finances.balance.amount;

function seed(
  options: Partial<ICampaign['options']> = {},
  updates: Partial<ICampaign> = {},
): void {
  const store = campaignStore();
  store.getState().createCampaign('Payments', 'mercenary');
  store.getState().updateCampaign({
    options: { ...live().options, useAcquisitionSystem: false, ...options },
    finances: { transactions: [], balance: new Money(START) },
    ...updates,
  });
}

const order = (partId: string, quantity: number, isConsumable = false) =>
  addAcquisitionRequest({
    partName: partId,
    partId,
    quantity,
    availability: AvailabilityRating.A,
    isConsumable,
  });

/** Run the ordering step for a number of days. */
function runDays(days: number): void {
  for (let day = 1; day <= days; day += 1) {
    const date = new Date(live().currentDate.getTime() + 86_400_000);
    campaignStore()
      .getState()
      .updateCampaign({
        ...acquisitionProcessor.process(live(), date, () => 0.99).campaign,
        currentDate: date,
      });
  }
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

describe('ordered parts', () => {
  it.each([
    ['standard-armor-pt', 10, 6_250, false],
    ['internal-structure-ct', 3, 3_750, false],
    // A ton of LRM 20 costs 30,000 and holds 6 rounds.
    ['ammo-ct-3-ammo-lrm-20', 5, 25_000, false],
    ['Medium Laser', 1, 40_000, false],
    // The checkbox is the player's; it does not make a weapon cheap.
    ['Medium Laser', 1, 40_000, true],
  ])('%s x%i cost %i C-bills once', (partId, quantity, cost, consumable) => {
    seed();
    expect(order(partId, quantity, consumable)).toMatchObject({
      applied: true,
    });
    expect(funds()).toBe(START - cost);
    runDays(100);
    expect(live().shoppingList?.items[0].status).toBe('delivered');
    expect(funds()).toBe(START - cost);
    expect(live().finances.transactions).toEqual([
      expect.objectContaining({ type: TransactionType.PartPurchase }),
    ]);
  });

  it('cost what the Solo workshop charges for the same tickets', () => {
    const repairQueue = buildTicketsFromUnitState({
      state: createInitialCombatState({
        unitId: 'unit',
        armorPerLocation: { CT: 4 },
        structurePerLocation: { CT: 3 },
        ammoPerBin: { 'ct-3-ammo-lrm-20': 1 },
      }),
      maxState: {
        unitId: 'unit',
        maxArmorPerLocation: { CT: 10 },
        maxStructurePerLocation: { CT: 6 },
        maxAmmoPerBin: { 'ct-3-ammo-lrm-20': 6 },
      },
      matchId: 'match-1',
      createdAt: '3025-01-01T00:00:00.000Z',
    });
    seed({}, { repairQueue });
    for (const need of partsNeeded(repairQueue, [], undefined))
      addAcquisitionRequest({ ...need, availability: AvailabilityRating.A });
    expect(START - funds()).toBe(6 * 625 + 3 * 1_250 + 5 * 5_000);
  });

  it('follow the campaign price settings', () => {
    seed({ acquisitionCostMultiplier: 2 });
    order('Medium Laser', 1);
    expect(funds()).toBe(START - 80_000);
  });

  it('are free where the campaign does not pay for repairs', () => {
    seed({ payForRepairs: false, payForAmmunition: true });
    order('Medium Laser', 1);
    expect(funds()).toBe(START);
    order('ammo-bin', 10);
    expect(funds()).toBe(START - 1_000);
  });

  it('are refused before the order when the campaign cannot pay', () => {
    seed();
    expect(order('Medium Laser', 3)).toEqual({
      applied: false,
      reason: 'This costs 120,000 C-bills and the campaign has 100,000.',
    });
    expect(funds()).toBe(START);
    expect(live().shoppingList?.items ?? []).toEqual([]);
  });

  // A new campaign pays half of the price back on a cancelled order.
  it('give the money back once when cancelled before they arrive', () => {
    seed();
    const { requestId } = order('Medium Laser', 2);
    expect(funds()).toBe(START - 80_000);
    expect(removeAcquisitionRequest(requestId!).applied).toBe(true);
    expect(removeAcquisitionRequest(requestId!).applied).toBe(false);
    expect(funds()).toBe(START - 40_000);
  });

  it('give nothing back once delivered, or when an older save ordered them free', () => {
    seed();
    const { requestId } = order('Medium Laser', 1);
    runDays(100);
    removeAcquisitionRequest(requestId!);
    expect(funds()).toBe(START - 40_000);

    const { requestId: free } = order('Medium Laser', 1);
    const [{ price: _price, ...old }] = live().shoppingList!.items;
    campaignStore()
      .getState()
      .updateCampaign({ shoppingList: { items: [old] } });
    const before = funds();
    expect(removeAcquisitionRequest(free!).applied).toBe(true);
    expect(funds()).toBe(before);
  });

  it('can only be ordered by the host of a shared campaign', () => {
    const session = createHostCoopSession('ROOM', 'match');
    seed();
    campaignStore().setState({
      campaign: { ...live(), coopSession: { ...session, mode: 'guest' } },
    });
    expect(order('Medium Laser', 1).applied).toBe(false);
    expect(funds()).toBe(START);
    campaignStore().setState({ campaign: { ...live(), coopSession: session } });
    expect(order('Medium Laser', 1).applied).toBe(true);
    expect(funds()).toBe(START - 40_000);
  });

  it('keep the price they were placed at, under an older flat rate', () => {
    seed();
    const { requestId } = order('Medium Laser', 1);
    // As saved before orders cost the catalog price.
    const [placed] = live().shoppingList!.items;
    campaignStore()
      .getState()
      .updateCampaign({
        shoppingList: { items: [{ ...placed, price: 10_000 }] },
      });
    const before = funds();
    expect(removeAcquisitionRequest(requestId!).applied).toBe(true);
    expect(funds()).toBe(before + 5_000);
  });
});
