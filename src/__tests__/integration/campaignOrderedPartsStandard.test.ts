/**
 * Parts ordered on a campaign without the acquisition system arrive.
 * Uses the live campaign store, its actions and the registered day pipeline.
 */
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { applyPreset } from '@/lib/campaign/presetService';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { partsNeeded } from '@/lib/campaign/repair/partsNeeded';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

const UNIT = 'roster-1';
const START = '3025-06-01T00:00:00.000Z';

const live = (): ICampaign => campaignStore().getState().campaign!;

/** A new campaign as the wizard makes it from the Standard preset. */
function startStandard(updates: Partial<ICampaign> = {}): void {
  campaignStore()
    .getState()
    .createCampaign(
      'Standard parts',
      CampaignType.MERCENARY,
      applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    );
  campaignStore()
    .getState()
    .updateCampaign({ currentDate: new Date(START), ...updates });
  expect(live().options.useAcquisitionSystem).toBe(false);
}

/** Advance real days through the store, as the dashboard does. */
async function advance(days: number): Promise<void> {
  expect(await campaignStore().getState().advanceDays(days)).toHaveLength(days);
}

const statuses = (): string[] =>
  live().shoppingList!.items.map((item) => item.status);

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
  _resetDayPipeline();
  _resetBuiltinRegistration();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  _resetDayPipeline();
  _resetBuiltinRegistration();
});

it('delivers ordered armor and structure so the repairs finish', async () => {
  const repairQueue = buildTicketsFromUnitState({
    state: {
      unitId: UNIT,
      currentArmorPerLocation: { CT: 4, LT: 7 },
      currentStructurePerLocation: { CT: 3 },
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: START,
    },
    maxState: {
      unitId: UNIT,
      maxArmorPerLocation: { CT: 10, LT: 8 },
      maxStructurePerLocation: { CT: 6 },
      maxAmmoPerBin: {},
    },
    matchId: 'match-1',
    createdAt: START,
  });
  startStandard({ repairQueue });
  for (const need of partsNeeded(repairQueue, [], undefined))
    addAcquisitionRequest({ ...need, availability: AvailabilityRating.A });
  expect(statuses()).toEqual(['pending', 'pending']);

  await advance(1);
  expect(statuses()).toEqual(['in_transit', 'in_transit']);
  for (const item of live().shoppingList!.items) {
    expect(item.status).toBe('in_transit');
    // Availability A takes two or three calendar months.
    const transit = campaignDaysBetween(
      new Date(item.orderedDate!),
      new Date(item.deliveryDate!),
    );
    expect(transit).toBeGreaterThanOrEqual(59);
    expect(transit).toBeLessThanOrEqual(92);
  }

  await advance(120);
  expect(statuses()).toEqual(['delivered', 'delivered']);
  expect(
    (live().repairQueue ?? []).filter((t) => t.status !== 'completed'),
  ).toEqual([]);
  expect(live().partsInventory).toEqual([]);
});

it('delivers each order an older save left open exactly once', async () => {
  const order = (
    id: string,
    overrides: Partial<IAcquisitionRequest> = {},
  ): IAcquisitionRequest => ({
    id,
    partId: id,
    partName: `Part ${id}`,
    quantity: 1,
    availability: AvailabilityRating.A,
    isConsumable: false,
    status: 'pending',
    attempts: 0,
    ...overrides,
  });
  const shoppingList: IShoppingList = {
    items: [
      order('untried'),
      // Failed rolls yesterday, so a retry wait would still hold it.
      order('failed', { attempts: 3, lastAttemptDate: START }),
      order('shipped', {
        status: 'in_transit',
        attempts: 1,
        orderedDate: START,
        deliveryDate: '3025-06-10T00:00:00.000Z',
      }),
    ],
  };
  startStandard({ shoppingList } as Partial<ICampaign>);

  await advance(1);
  expect(statuses()).toEqual(['in_transit', 'in_transit', 'in_transit']);

  await advance(120);
  expect(statuses()).toEqual(['delivered', 'delivered', 'delivered']);
  // Nothing consumes these names, so a second delivery would raise a count.
  expect(
    live()
      .partsInventory?.map((item) => [item.partName, item.quantity])
      .sort(),
  ).toEqual([
    ['Part failed', 1],
    ['Part shipped', 1],
    ['Part untried', 1],
  ]);
});
