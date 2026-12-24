import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { addInventoryItem } from '@/lib/campaign/partsInventory';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  performAcquisitionRoll,
  type RandomFn,
} from '../acquisition/acquisitionRoll';
import {
  deliveryDateFrom,
  rollTransitUnits,
  type TransitUnit,
} from '../acquisition/deliveryTime';
import {
  acquisitionModifiers,
  IMPOSSIBLE,
} from '../acquisition/planetaryModifiers';
import {
  getPendingRequests,
  getInTransitRequests,
  updateRequest,
  canAttemptAcquisition,
  normalizeShoppingList,
  acquisitionInventoryId,
} from '../acquisition/shoppingList';
import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
  getDayPipeline,
} from '../dayPipeline';
import { hiredTechnicians } from '../maintenance/technicians';

const processorId = 'acquisition';

function createAcquisitionEvent(
  eventType: 'acquisition_success' | 'acquisition_failure' | 'delivery',
  request: IAcquisitionRequest,
  deliveryDate?: string,
): IDayEvent {
  const baseDescription = `${request.partName} (${request.quantity}x)`;

  let description: string;
  let severity: 'info' | 'warning' | 'critical';

  switch (eventType) {
    case 'acquisition_success':
      description = `Acquisition successful: ${baseDescription}`;
      severity = 'info';
      break;
    case 'acquisition_failure':
      description = `Acquisition failed: ${baseDescription}`;
      severity = 'warning';
      break;
    case 'delivery':
      description = `Delivery arrived: ${baseDescription}`;
      severity = 'info';
      break;
  }

  return {
    type: 'acquisition',
    description,
    severity,
    data: {
      eventType,
      requestId: request.id,
      partName: request.partName,
      quantity: request.quantity,
      availability: request.availability,
      deliveryDate,
    },
  };
}

/**
 * Ship pending requests. With availability rolls, each request that may be
 * attempted today is rolled for; without them (acquisition system off) every
 * pending request ships at once. Shipping fixes the delivery date for good: an
 * order already in transit keeps the date it was given, whatever rule or option
 * set it. No more than `searches` rolls are made; the requests left over are
 * not marked, so the next day takes them up.
 */
function processPendingAcquisitions(
  campaign: ICampaign,
  shoppingList: IShoppingList,
  currentDate: Date,
  random: RandomFn,
  searches: number,
): { updatedList: IShoppingList; events: IDayEvent[] } {
  let searchesLeft = searches;
  const transitUnit: TransitUnit | undefined =
    campaign.options.acquisitionTransitUnit;
  const rollsAvailability = campaign.options.useAcquisitionSystem === true;
  const pending = getPendingRequests(shoppingList);
  const events: IDayEvent[] = [];
  let updatedList = shoppingList;

  for (const request of pending) {
    // The retry wait spaces out rolls, so it applies only when rolling.
    if (rollsAvailability && !canAttemptAcquisition(request, currentDate))
      continue;
    const modifiers = rollsAvailability
      ? acquisitionModifiers(campaign, request.partId)
      : [];
    // As in MekHQ (Campaign.acquireEquipment), a part that cannot be found
    // here takes nobody's time.
    if (rollsAvailability && !modifiers.some((m) => m.value >= IMPOSSIBLE)) {
      if (searchesLeft <= 0) continue;
      searchesLeft -= 1;
    }
    const success =
      !rollsAvailability ||
      performAcquisitionRoll(
        request.id,
        request.availability,
        request.isConsumable,
        modifiers,
        random,
      ).success;

    if (success) {
      const deliveryDate = deliveryDateFrom(
        currentDate,
        rollTransitUnits(request.availability, random),
        transitUnit,
      );

      updatedList = updateRequest(updatedList, request.id, {
        status: 'in_transit',
        deliveryDate: deliveryDate.toISOString(),
        orderedDate: currentDate.toISOString(),
        attempts: (request.attempts || 0) + 1,
        lastAttemptDate: currentDate.toISOString(),
      });

      events.push(
        createAcquisitionEvent(
          'acquisition_success',
          request,
          deliveryDate.toISOString(),
        ),
      );
    } else {
      updatedList = updateRequest(updatedList, request.id, {
        status: 'pending',
        attempts: (request.attempts || 0) + 1,
        lastAttemptDate: currentDate.toISOString(),
      });

      events.push(createAcquisitionEvent('acquisition_failure', request));
    }
  }

  return { updatedList, events };
}

function processDeliveries(
  shoppingList: IShoppingList,
  currentDate: Date,
): {
  updatedList: IShoppingList;
  events: IDayEvent[];
  deliveredItems: readonly IPartsInventoryItem[];
} {
  const inTransit = getInTransitRequests(shoppingList);
  const events: IDayEvent[] = [];
  const deliveredItems: IPartsInventoryItem[] = [];
  let updatedList = shoppingList;

  for (const request of inTransit) {
    if (!request.deliveryDate) continue;

    const deliveryDate = new Date(request.deliveryDate);
    if (deliveryDate <= currentDate) {
      updatedList = updateRequest(updatedList, request.id, {
        status: 'delivered',
      });

      events.push(
        createAcquisitionEvent('delivery', request, request.deliveryDate),
      );
      deliveredItems.push({
        inventoryId: acquisitionInventoryId(request.id),
        partId: request.partId,
        partName: request.partName,
        quantity: request.quantity,
        source: 'acquisition',
        acquiredAt: currentDate.toISOString(),
      });
    }
  }

  return { updatedList, events, deliveredItems };
}

type AcquisitionDayProcessor = IDayProcessor & {
  process(
    campaign: ICampaign,
    date: Date,
    random?: RandomFn,
  ): IDayProcessorResult;
};

/**
 * MekHQ's searchers are its support people with a tech skill, each good for
 * MAX_ACQUISITIONS searches a day (ForceHumanResources.java:1655-1735,
 * CampaignNewDayManager.java:1001). Ours are the hired technicians; with none,
 * or without a roster, the workshop counts as one. 0 means no limit.
 */
function searchesPerDay(
  campaign: ICampaign,
  stores: Pick<ICampaignDayStores, 'roster'> | undefined,
): number {
  const each = campaign.options.maxAcquisitions ?? 0;
  if (each <= 0) return Number.POSITIVE_INFINITY;
  const hired = stores
    ? hiredTechnicians(stores.roster.getState().pilots).length
    : 0;
  return each * Math.max(1, hired);
}

export function createAcquisitionProcessor(
  stores?: Pick<ICampaignDayStores, 'roster'>,
): AcquisitionDayProcessor {
  return {
    id: processorId,
    phase: DayPhase.EVENTS,
    displayName: 'Acquisition',

    process(
      campaign: ICampaign,
      date: Date,
      // D-10 (2026-06-09 audit, W3.4): the production default is the
      // campaign's seeded daily stream; tests can still inject their own.
      random?: RandomFn,
    ): IDayProcessorResult {
      const rolls: RandomFn =
        random ?? createDailyRandom(campaign, date, processorId);

      const shoppingList = normalizeShoppingList(
        campaign.shoppingList,
        date,
        campaign.partsInventory,
      );
      // oxlint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (
        !shoppingList ||
        !shoppingList.items ||
        shoppingList.items.length === 0
      ) {
        return { events: [], campaign };
      }

      const allEvents: IDayEvent[] = [];
      // oxlint-disable-next-line @typescript-eslint/no-unsafe-assignment
      let updatedList = shoppingList;

      const pendingResult = processPendingAcquisitions(
        campaign,
        updatedList,
        date,
        rolls,
        searchesPerDay(campaign, stores),
      );
      updatedList = pendingResult.updatedList;
      allEvents.push(...pendingResult.events);

      const deliveryResult = processDeliveries(updatedList, date);
      updatedList = deliveryResult.updatedList;
      allEvents.push(...deliveryResult.events);
      let partsInventory = campaign.partsInventory ?? [];
      for (const item of deliveryResult.deliveredItems) {
        partsInventory = addInventoryItem(partsInventory, item);
      }

      const updatedCampaign: ICampaign & { shoppingList: IShoppingList } = {
        ...campaign,
        shoppingList: updatedList,
        partsInventory,
      };

      return { events: allEvents, campaign: updatedCampaign as ICampaign };
    },
  };
}

export const acquisitionProcessor = createAcquisitionProcessor();

export function registerAcquisitionProcessor(): void {
  getDayPipeline().register(acquisitionProcessor);
}
