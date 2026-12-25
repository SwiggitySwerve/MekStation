/**
 * Ordered and stored parts reach the repair tickets that wait for them.
 * Uses the live campaign store, its actions and the day processors.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { createAcquisitionProcessor } from '@/lib/campaign/processors/acquisitionProcessor';
import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { partsNeeded } from '@/lib/campaign/repair/partsNeeded';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { campaignDateFrom } from '@/types/campaign/campaignStart';
import { Money } from '@/types/campaign/Money';

const acquisitionProcessor = createAcquisitionProcessor();

const UNIT = 'roster-1';
const NOW = '3025-06-01T00:00:00.000Z';
/** The longest delivery of an available part is three months. */
const DELIVERY_DAYS = 100;

/** The names a battle records are the critical-slot texts of the unit file. */
function componentTicket(name: string): IRepairTicket {
  const [ticket] = buildTicketsFromUnitState({
    state: {
      unitId: UNIT,
      currentArmorPerLocation: { CT: 10 },
      currentStructurePerLocation: { CT: 6 },
      destroyedLocations: [],
      destroyedComponents: [
        {
          location: 'unknown',
          slot: -1,
          componentType: 'unknown',
          name,
          destroyedAt: 'match-1',
        },
      ],
      heatEnd: 0,
      ammoRemaining: {},
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: NOW,
    },
    maxState: {
      unitId: UNIT,
      maxArmorPerLocation: { CT: 10 },
      maxStructurePerLocation: { CT: 6 },
      maxAmmoPerBin: {},
    },
    matchId: 'match-1',
    createdAt: NOW,
  });
  return ticket;
}

function seed(updates: Partial<ICampaign> = {}): ICampaign {
  const store = campaignStore();
  // A year in which every part ordered here is on sale.
  store.getState().createCampaign('Parts', 'mercenary', undefined, {
    startDate: campaignDateFrom('3062-01-01'),
  });
  const base = store.getState().campaign!;
  store.getState().updateCampaign({
    options: { ...base.options, useAcquisitionSystem: true },
    finances: { transactions: [], balance: new Money(1_000_000) },
    ...updates,
  });
  return store.getState().campaign!;
}

const live = (): ICampaign => campaignStore().getState().campaign!;

/** Run the ordering and repair steps of one day after another. */
function runDays(campaign: ICampaign, days: number): ICampaign {
  let next = campaign;
  for (let day = 1; day <= days; day += 1) {
    const date = new Date(
      campaign.currentDate.getTime() + day * 24 * 60 * 60 * 1000,
    );
    next = repairProgressProcessor.process(next, date).campaign;
    next = acquisitionProcessor.process(next, date, () => 0.99).campaign;
  }
  return next;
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
    ['Medium Laser', 'Medium Laser'],
    ['ISERMediumLaser', 'ER Medium Laser'],
    ['Autocannon/20', 'AC/20'],
    ['Medium Laser (OMNIPOD)', 'Medium Laser'],
    ['Lower Arm Actuator', 'Lower Arm Actuator'],
  ])('finish the ticket for %s when the player orders %s', (name, typed) => {
    seed({ repairQueue: [componentTicket(name)] });
    addAcquisitionRequest({
      partName: typed,
      quantity: 1,
      availability: AvailabilityRating.A,
      isConsumable: false,
    });
    const after = runDays(live(), DELIVERY_DAYS);
    expect(after.shoppingList?.items[0].status).toBe('delivered');
    expect(after.repairQueue?.[0]?.status ?? 'completed').toBe('completed');
    expect(after.partsInventory).toEqual([]);
  });
});

it('names every part a damaged unit needs so each can be ordered', () => {
  const repairQueue = buildTicketsFromUnitState({
    state: {
      unitId: UNIT,
      currentArmorPerLocation: { CT: 4, LT: 7 },
      currentStructurePerLocation: { CT: 3 },
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: { 'ct-3-ammo-lrm-20': 1 },
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: NOW,
    },
    maxState: {
      unitId: UNIT,
      maxArmorPerLocation: { CT: 10, LT: 8 },
      maxStructurePerLocation: { CT: 6 },
      maxAmmoPerBin: { 'ct-3-ammo-lrm-20': 6 },
    },
    matchId: 'match-1',
    createdAt: NOW,
  });
  seed({ repairQueue });
  const needs = partsNeeded(repairQueue, [], undefined);
  expect(needs.map((need) => [need.partName, need.quantity])).toEqual([
    ['Armor Points', 7],
    ['Internal Structure, Center Torso', 3],
    ['LRM 20 Ammo, Center Torso', 5],
  ]);
  for (const need of needs)
    addAcquisitionRequest({ ...need, availability: AvailabilityRating.A });
  expect(partsNeeded(repairQueue, [], live().shoppingList)).toEqual([]);

  const after = runDays(live(), DELIVERY_DAYS);
  expect(
    (after.repairQueue ?? []).filter((t) => t.status !== 'completed'),
  ).toEqual([]);
  expect(after.partsInventory).toEqual([]);
});

it('uses parts an older save stored under the unit-and-part name', () => {
  const lot: IPartsInventoryItem = {
    inventoryId: 'salvage-match-0-opponent-1-enemy::Medium Laser',
    partId: 'opponent-1-enemy::Medium Laser',
    partName: 'Medium Laser',
    quantity: 1,
    source: 'salvage',
    acquiredAt: NOW,
  };
  const campaign = seed({
    partsInventory: [lot],
    repairQueue: [{ ...componentTicket('Medium Laser'), remainingHours: 4 }],
  });
  const after = runDays(campaign, 1);
  expect(after.repairQueue?.[0].status).toBe('completed');
  expect(after.partsInventory).toEqual([]);
});
