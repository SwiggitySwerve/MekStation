/**
 * The parts a refit buys are orders on the campaign's shopping list, searched
 * for and delivered like any other order (`acquisition/`), and no hour is
 * worked until all have arrived. MekHQ e7adc2c6f Refit.java:1282-1306 (`begin`
 * orders them), 1504-1516 (`partsInTransit`). An arrived part belongs to the
 * refit and never enters stores (java:1459-1468, `setRefitUnit`). A spare
 * already bought and on its way to stores is set aside instead of buying
 * another (java:1382-1390, 1408-1446).
 */
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';

import type { IRefitPart } from './refitParts';

import { shownArrival } from '../acquisition/heldDeliveries';
import { partAvailability } from '../acquisition/partTechnology';
import { asOrdered } from '../acquisition/searchPlaces';
import {
  batchId,
  createAcquisitionRequest,
  DEFAULT_PART_AVAILABILITY,
  deliveredLot,
  findRequest,
  orderOfBatch,
  takeFromRequest,
} from '../acquisition/shoppingList';
import { BIN_PART, partIdFor } from '../partIdentity';
import { addInventoryItem } from '../partsInventory';
import { REFUND } from '../repair/orderPayment';
import { displayPartNames } from '../repair/partDisplayName';

/** One order for each kind of part; the refit's price already paid for them. */
export function refitRequests(
  campaign: ICampaign,
  orderId: string,
  toBuy: readonly IRefitPart[],
): readonly IAcquisitionRequest[] {
  const wanted = new Map<
    string,
    { name: string; quantity: number; unitsPerRoll?: number }
  >();
  for (const part of toBuy) {
    const partId = partIdFor(part.stock?.partId ?? part.partId);
    const quantity = part.stock?.quantity ?? part.quantity ?? 1;
    wanted.set(partId, {
      name: part.stock?.name ?? part.name ?? part.partId,
      quantity: (wanted.get(partId)?.quantity ?? 0) + quantity,
      ...(part.stock?.soldBy && { unitsPerRoll: part.stock.soldBy }),
    });
  }
  const year = campaign.currentDate.getUTCFullYear();
  return Array.from(wanted, ([partId, { name, ...counted }]) => ({
    ...asOrdered(
      campaign,
      createAcquisitionRequest({
        partId,
        partName: name,
        ...counted,
        availability:
          partAvailability(campaign, partId, year) ?? DEFAULT_PART_AVAILABILITY,
        isConsumable: BIN_PART.test(partId),
      }),
    ),
    refitOrderId: orderId,
  }));
}

/**
 * The parts to buy that the campaign never finds, because it bars extinct
 * parts. A refit that orders one waits until it is cancelled, as in MekHQ.
 * Without the acquisition system nothing is searched for and all orders ship.
 */
export const barredParts = (
  campaign: ICampaign,
  toBuy: readonly IRefitPart[],
): readonly string[] =>
  campaign.options.useAcquisitionSystem
    ? refitRequests(campaign, '', toBuy)
        .filter(({ barredWhenOrdered }) => barredWhenOrdered)
        .map(({ partName }) => displayPartNames(partName))
    : [];

export interface IRefitWait {
  /** What has not arrived, one entry for each kind of part. */
  readonly parts: readonly string[];
  /** When the last of it arrives; absent while any is still looked for. */
  readonly arrivesOn?: string;
}

/**
 * What the refit order still waits for. Undefined when nothing is on order for
 * it, as for every order saved before refits ordered their parts.
 */
export function refitWait(
  campaign: ICampaign,
  orderId: string,
): IRefitWait | undefined {
  const open = (campaign.shoppingList?.items ?? []).filter(
    (item) => item.refitOrderId === orderId && item.status !== 'delivered',
  );
  if (open.length === 0) return undefined;
  const dates = open.flatMap(({ status, deliveryDate }) =>
    status === 'in_transit' && deliveryDate ? [deliveryDate] : [],
  );
  const last = dates.toSorted().at(-1);
  // Units found before the rest are an order of their own.
  const waiting = new Map<string, number>();
  for (const { partName, quantity } of open)
    waiting.set(partName, (waiting.get(partName) ?? 0) + quantity);
  return {
    parts: Array.from(waiting, ([partName, quantity]) => {
      const name = displayPartNames(partName);
      return quantity > 1 ? `${quantity} × ${name}` : name;
    }),
    ...(last &&
      dates.length === open.length && {
        arrivesOn: shownArrival(campaign, last),
      }),
  };
}

/** What is on its way to stores, as lots named by their orders. */
export const sparesOnTheWay = (
  list: IShoppingList | undefined,
): IPartsInventory =>
  (list?.items ?? [])
    .filter(
      ({ status, refitOrderId }) => status === 'in_transit' && !refitOrderId,
    )
    .map((order) => ({
      ...deliveredLot(order, new Date(0)),
      inventoryId: order.id,
    }));

/** Batch ids count searches from 0; a refit's share of an order starts here. */
const REFIT_SHARE = 1000;

/** The list with these lots of `sparesOnTheWay` set aside for the refit. */
export function setAsideForRefit(
  list: IShoppingList,
  lots: IPartsInventory,
  refitOrderId: string,
  { currentDate, finances }: Pick<ICampaign, 'currentDate' | 'finances'>,
): IShoppingList {
  let next = list;
  for (const { inventoryId, quantity } of lots) {
    const order = findRequest(next, inventoryId);
    if (!order) continue;
    // An id of the order it was paid with, for a refund after the refit. One
    // refunded today has left the list, but its id takes no second refund.
    const share = (place: number): string => {
      const id = batchId(
        orderOfBatch(order.id),
        currentDate,
        REFIT_SHARE,
        place,
      );
      const used =
        findRequest(next, id) ||
        finances.transactions.some((entry) => entry.id === REFUND + id);
      return used ? share(place + 1) : id;
    };
    next = takeFromRequest(next, order, quantity, share(0), {
      refitOrderId,
      takenOver: true,
    });
  }
  return next;
}

/**
 * The orders and stores after an unstarted refit is cancelled. Its own orders
 * go, because the refund covers them; a spare it had set aside is an ordinary
 * order again, and is in stores if it has arrived.
 */
export function releaseRefitRequests(
  { items }: IShoppingList,
  inventory: IPartsInventory | undefined,
  orderId: string,
  date: Date,
): {
  readonly shoppingList: IShoppingList;
  readonly partsInventory: IPartsInventory;
} {
  let partsInventory = inventory ?? [];
  const kept = items.flatMap((item) => {
    if (item.refitOrderId !== orderId) return [item];
    if (!item.takenOver) return [];
    const { refitOrderId: _refit, takenOver: _taken, ...spare } = item;
    if (spare.status === 'delivered')
      partsInventory = addInventoryItem(
        partsInventory,
        deliveredLot(spare, date),
      );
    return [spare];
  });
  return { shoppingList: { items: kept }, partsInventory };
}
