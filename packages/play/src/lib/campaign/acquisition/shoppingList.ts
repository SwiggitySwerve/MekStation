/**
 * Shopping List Queue Management
 *
 * Immutable queue updates for acquisition requests; a list that needs no repair
 * is handed back as it is.
 *
 * Based on MekHQ ShoppingList.java queue management patterns.
 */

import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import {
  type AcquisitionStatus,
  AvailabilityRating,
  type IAcquisitionRequest,
  type IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import { itemAt } from '@/utils/indexed';
import { generateUUID } from '@/utils/uuid';

import { addCampaignDays, campaignDaysBetween } from '../campaignCalendar';

/** MekHQ WAITING_PERIOD default, owner ruling D7.
 * https://github.com/MegaMek/mekhq/blob/e7adc2c6f3b17ec8ad243d30843e22207fe935e4/MekHQ/src/mekhq/campaign/campaignOptions/CampaignOption.java#L224-L225
 */
export const ACQUISITION_RETRY_WAIT_DAYS = 7;

/**
 * The rating of a part nothing rates: the order form's first choice, and what
 * the restock and a refit order with.
 */
export const DEFAULT_PART_AVAILABILITY = AvailabilityRating.D;

export function acquisitionInventoryId(requestId: string): string {
  return `acquisition-${requestId}`;
}

/** What a delivered order adds to stores. */
export const deliveredLot = (
  { id, partId, partName, quantity, unitTonnage }: IAcquisitionRequest,
  date: Date,
): IPartsInventoryItem => ({
  inventoryId: acquisitionInventoryId(id),
  partId,
  partName,
  quantity,
  source: 'acquisition',
  acquiredAt: date.toISOString(),
  ...(unitTonnage !== undefined && { unitTonnage }),
});

export function createAcquisitionRequest(
  params: Pick<
    IAcquisitionRequest,
    | 'partId'
    | 'partName'
    | 'quantity'
    | 'availability'
    | 'isConsumable'
    | 'price'
    | 'unitTonnage'
    | 'ratedAs'
    | 'unitsPerRoll'
  >,
  id = `req-${generateUUID()}`,
): IAcquisitionRequest {
  return {
    ...params,
    id,
    status: 'pending',
    attempts: 0,
    rollPerItem: true,
  };
}

/** A wait of 0 days means the next day, not twice on one day. */
const searchWait = (days: number): number => Math.max(1, days);

/**
 * The day an order that was not found is searched for again: `today` when its
 * day has passed without anyone getting to it.
 */
export function nextSearchDate(
  { lastAttemptDate }: Pick<IAcquisitionRequest, 'lastAttemptDate'>,
  today: Date,
  waitDays: number = ACQUISITION_RETRY_WAIT_DAYS,
): Date | undefined {
  if (!lastAttemptDate) return undefined;
  const due = addCampaignDays(new Date(lastAttemptDate), searchWait(waitDays));
  return due < today ? today : due;
}

export function canAttemptAcquisition(
  request: IAcquisitionRequest,
  date: Date,
  waitDays: number = ACQUISITION_RETRY_WAIT_DAYS,
): boolean {
  if (request.status !== 'pending') return false;
  if (!request.lastAttemptDate) return true;
  return (
    campaignDaysBetween(new Date(request.lastAttemptDate), date) >=
    searchWait(waitDays)
  );
}

/** Repair old saves without random IDs, stock credits or repeated date changes. */
export function normalizeShoppingList(
  list: IShoppingList | undefined,
  currentDate: Date | string,
  inventory: readonly IPartsInventoryItem[] = [],
): IShoppingList | undefined {
  if (!list?.items) return list;
  const reserved = new Set(list.items.map((item) => item.id));
  const inventoryIds = new Set(inventory.map((item) => item.inventoryId));
  const isReserved = (id: string): boolean =>
    reserved.has(id) || inventoryIds.has(acquisitionInventoryId(id));
  const keepers = new Map<string, number>();
  list.items.forEach((item, index) => {
    const prior = keepers.get(item.id);
    if (
      prior === undefined ||
      (item.status === 'delivered' &&
        itemAt(list.items, prior).status !== 'delivered')
    ) {
      keepers.set(item.id, index);
    }
  });
  const items = list.items.map((item, index): IAcquisitionRequest => {
    let id = item.id;
    if (
      keepers.get(id) !== index ||
      (item.status !== 'delivered' &&
        inventoryIds.has(acquisitionInventoryId(id)))
    ) {
      const prefix = `${item.id}-legacy-${index + 1}`;
      id = prefix;
      let suffix = 1;
      while (isReserved(id)) id = `${prefix}-${suffix++}`;
      reserved.add(id);
    }
    const status = item.status === 'failed' ? 'pending' : item.status;
    const needsAttemptDate =
      status === 'pending' &&
      (item.status === 'failed' || item.attempts > 0) &&
      (!item.lastAttemptDate ||
        !Number.isFinite(new Date(item.lastAttemptDate).getTime()));
    const lastAttemptDate = needsAttemptDate
      ? new Date(currentDate).toISOString()
      : item.lastAttemptDate;
    if (
      id === item.id &&
      status === item.status &&
      lastAttemptDate === item.lastAttemptDate
    )
      return item;
    return {
      ...item,
      id,
      status,
      ...(lastAttemptDate !== undefined ? { lastAttemptDate } : {}),
    };
  });
  return items.every((item, index) => item === list.items[index])
    ? list
    : { ...list, items };
}

/** Throws when the list already holds an order with this id. */
export function addRequest(
  list: IShoppingList,
  request: IAcquisitionRequest,
): IShoppingList {
  if (list.items.some((item) => item.id === request.id)) {
    throw new Error(`Acquisition request ID already exists: ${request.id}`);
  }
  return {
    items: [...list.items, request],
  };
}

export function removeRequest(
  list: IShoppingList,
  requestId: string,
): IShoppingList {
  return {
    items: list.items.filter((item) => item.id !== requestId),
  };
}

/** Where an order may go from each status (`RULES.md`). */
const REQUEST_MOVES: Readonly<
  Record<AcquisitionStatus, readonly AcquisitionStatus[]>
> = {
  pending: ['pending', 'in_transit'],
  rolling: [],
  in_transit: ['delivered'],
  delivered: [],
  failed: [],
};

/** Whether the order may go where `updates` puts it, if they name a status. */
const mayUpdate = (
  request: IAcquisitionRequest,
  updates: Partial<IAcquisitionRequest>,
): boolean =>
  !('status' in updates) ||
  (updates.status !== undefined &&
    REQUEST_MOVES[request.status].includes(updates.status));

/**
 * The only writer of an order's status once `normalizeShoppingList` has read an
 * old save. The same list when it does not hold the order, or the order may not
 * go there.
 */
export function updateRequest(
  list: IShoppingList,
  requestId: string,
  updates: Partial<IAcquisitionRequest>,
): IShoppingList {
  const request = findRequest(list, requestId);
  if (!request || !mayUpdate(request, updates)) return list;
  return {
    items: list.items.map((item) =>
      item.id === requestId ? { ...item, ...updates } : item,
    ),
  };
}

/** The id of units found for an order by one searcher on one planet that day. */
export const batchId = (
  orderId: string,
  date: Date,
  turn: number,
  place: number,
): string => `${orderId}-${date.toISOString().slice(0, 10)}-${turn}-${place}`;

/** The order a batch was found for; any other id is an order itself. */
export const orderOfBatch = (id: string): string =>
  id.replace(/-\d{4}-\d{2}-\d{2}-\d+-\d+$/, '');

/**
 * `count` of an order's units take `updates`. All of them: the order itself
 * does. Fewer: they become an order of their own, `id`, with their share of the
 * price, and the order keeps the rest. Units and price are those the list holds
 * now. The same list when the order has not that many units, or `updateRequest`
 * would refuse the updates. Throws when the list already holds the order `id`.
 */
export function takeFromRequest(
  list: IShoppingList,
  { id: requestId }: Pick<IAcquisitionRequest, 'id'>,
  count: number,
  id: string,
  updates: Partial<IAcquisitionRequest>,
): IShoppingList {
  const request = findRequest(list, requestId);
  if (!request || !mayUpdate(request, updates)) return list;
  if (!(count > 0 && count <= request.quantity)) return list;
  if (count === request.quantity)
    return updateRequest(list, requestId, updates);
  const { price } = request;
  const share =
    price === undefined
      ? undefined
      : Math.round((price * count) / request.quantity);
  return addRequest(
    updateRequest(list, request.id, {
      quantity: request.quantity - count,
      ...(share === undefined ? {} : { price: (price as number) - share }),
    }),
    {
      ...request,
      ...updates,
      id,
      splitFrom: request.id,
      quantity: count,
      ...(share === undefined ? {} : { price: share }),
    },
  );
}

export function findRequest(
  list: IShoppingList,
  requestId: string,
): IAcquisitionRequest | undefined {
  return list.items.find((item) => item.id === requestId);
}

export function getPendingRequests(
  list: IShoppingList,
): readonly IAcquisitionRequest[] {
  return list.items.filter((item) => item.status === 'pending');
}

export function getInTransitRequests(
  list: IShoppingList,
): readonly IAcquisitionRequest[] {
  return list.items.filter((item) => item.status === 'in_transit');
}
