import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { addInventoryItem } from '@/lib/campaign/partsInventory';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';

import type { ICampaignDayStores } from '../campaignDayStores';

import { type RandomFn } from '../acquisition/acquisitionRoll';
import {
  deliveryDateFrom,
  rollTransitUnits,
} from '../acquisition/deliveryTime';
import { deliveriesHeld } from '../acquisition/heldDeliveries';
import {
  createAcquisitionEvent,
  searchForParts,
} from '../acquisition/partSearch';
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

/**
 * Ship every pending request at once: with the acquisition system off nothing
 * is searched or rolled. Shipping fixes the delivery date for good: an order
 * already in transit keeps the date it was given, whatever rule or option set
 * it.
 */
function shipAll(
  campaign: ICampaign,
  shoppingList: IShoppingList,
  currentDate: Date,
  random: RandomFn,
): { updatedList: IShoppingList; events: IDayEvent[] } {
  const events: IDayEvent[] = [];
  let updatedList = shoppingList;

  for (const request of getPendingRequests(shoppingList)) {
    const deliveryDate = deliveryDateFrom(
      currentDate,
      rollTransitUnits(request.availability, random),
      campaign.options.acquisitionTransitUnit,
    ).toISOString();
    updatedList = updateRequest(updatedList, request.id, {
      status: 'in_transit',
      deliveryDate,
      orderedDate: currentDate.toISOString(),
      attempts: (request.attempts || 0) + 1,
      lastAttemptDate: currentDate.toISOString(),
    });
    events.push(
      createAcquisitionEvent('acquisition_success', request, deliveryDate),
    );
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
      // A refit's part is fitted by the refit; it is never a spare.
      if (request.refitOrderId) continue;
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

      // The retry wait spaces out rolls, so it applies only when rolling.
      const pendingResult =
        campaign.options.useAcquisitionSystem === true
          ? searchForParts(
              campaign,
              updatedList,
              getPendingRequests(updatedList).filter((request) =>
                canAttemptAcquisition(
                  request,
                  date,
                  campaign.options.partSearchWaitDays,
                ),
              ),
              date,
              rolls,
              stores?.roster.getState().pilots ?? [],
              // An order rolled unit by unit has a stream of its own, so it
              // moves no other order's dice.
              (requestId) =>
                random ??
                createDailyRandom(
                  campaign,
                  date,
                  `${processorId}:${requestId}`,
                ),
            )
          : shipAll(campaign, updatedList, date, rolls);
      updatedList = pendingResult.updatedList;
      allEvents.push(...pendingResult.events);

      // What is due while the force travels waits and arrives with it.
      const deliveryResult = deliveriesHeld(campaign, date)
        ? { updatedList, events: [], deliveredItems: [] }
        : processDeliveries(updatedList, date);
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
