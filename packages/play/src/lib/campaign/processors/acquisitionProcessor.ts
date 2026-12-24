import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { addInventoryItem } from '@/lib/campaign/partsInventory';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';

import {
  performAcquisitionRoll,
  type RandomFn,
} from '../acquisition/acquisitionRoll';
import {
  deliveryDateFrom,
  rollTransitUnits,
  type TransitUnit,
} from '../acquisition/deliveryTime';
import { acquisitionModifiers } from '../acquisition/planetaryModifiers';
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
 * set it.
 */
function processPendingAcquisitions(
  campaign: ICampaign,
  shoppingList: IShoppingList,
  currentDate: Date,
  random: RandomFn,
): { updatedList: IShoppingList; events: IDayEvent[] } {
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
    const success =
      !rollsAvailability ||
      performAcquisitionRoll(
        request.id,
        request.availability,
        request.isConsumable,
        acquisitionModifiers(campaign, request.partId),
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

export const acquisitionProcessor: IDayProcessor & {
  process(
    campaign: ICampaign,
    date: Date,
    random?: RandomFn,
  ): IDayProcessorResult;
} = {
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

export function registerAcquisitionProcessor(): void {
  getDayPipeline().register(acquisitionProcessor);
}
