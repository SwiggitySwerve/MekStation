/**
 * The parts a refit buys are orders on the campaign's shopping list, searched
 * for and delivered like any other order (`acquisition/`), and no hour is
 * worked until all have arrived. MekHQ e7adc2c6f Refit.java:1282-1306 (`begin`
 * orders them), 1504-1516 (`partsInTransit`). An arrived part belongs to the
 * refit and never enters stores (java:1459-1468, `setRefitUnit`).
 */
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import type { IRefitPart } from './refitParts';

import { shownArrival } from '../acquisition/heldDeliveries';
import { partAvailability } from '../acquisition/partTechnology';
import {
  createAcquisitionRequest,
  DEFAULT_PART_AVAILABILITY,
} from '../acquisition/shoppingList';
import { BIN_PART, partIdFor } from '../partIdentity';
import { displayPartNames } from '../repair/partDisplayName';

/** One order for each kind of part; the refit's price already paid for them. */
export function refitRequests(
  campaign: Pick<ICampaign, 'campaignType' | 'currentDate'>,
  orderId: string,
  toBuy: readonly IRefitPart[],
): readonly IAcquisitionRequest[] {
  const wanted = new Map<string, { name: string; quantity: number }>();
  for (const part of toBuy) {
    const partId = partIdFor(part.stock?.partId ?? part.partId);
    const quantity = part.stock?.quantity ?? part.quantity ?? 1;
    wanted.set(partId, {
      name: part.stock?.name ?? part.name ?? part.partId,
      quantity: (wanted.get(partId)?.quantity ?? 0) + quantity,
    });
  }
  const year = campaign.currentDate.getUTCFullYear();
  return Array.from(wanted, ([partId, { name, quantity }]) => ({
    ...createAcquisitionRequest({
      partId,
      partName: name,
      quantity,
      availability:
        partAvailability(campaign, partId, year) ?? DEFAULT_PART_AVAILABILITY,
      isConsumable: BIN_PART.test(partId),
    }),
    refitOrderId: orderId,
  }));
}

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

/** The shopping list without a cancelled, unstarted refit's orders. */
export function withoutRefitRequests(
  list: IShoppingList,
  orderId: string,
): IShoppingList {
  return { items: list.items.filter((item) => item.refitOrderId !== orderId) };
}
