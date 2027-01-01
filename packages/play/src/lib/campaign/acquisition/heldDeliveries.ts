/**
 * Whether parts and units that are due wait because the force is travelling.
 * MekHQ e7adc2c6f location/LocationNewDayUtil.java:134-143,184-187.
 */
import type { IShoppingList } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { isInTransit } from '@/lib/campaign/isInTransit';

/**
 * True while the option is on and `date` falls before the journey's arrival;
 * what is due joins on the day the force arrives.
 */
export function deliveriesHeld(campaign: ICampaign, date: Date): boolean {
  const { arrivesOn, options } = campaign;
  return (
    options.holdDeliveriesInTransit === true && isInTransit(arrivesOn, date)
  );
}

/**
 * The day something due on `due` really arrives, as it looks today: the end of
 * the journey when that is later and deliveries are held, else `due`.
 */
export function shownArrival(campaign: ICampaign, due: string): string {
  const { arrivesOn, currentDate } = campaign;
  return arrivesOn !== undefined &&
    deliveriesHeld(campaign, currentDate) &&
    new Date(arrivesOn) > new Date(due)
    ? arrivesOn.slice(0, due.length)
    : due;
}

/** The campaign's orders, each one on its way with its `shownArrival`. */
export function ordersAsShown(campaign: ICampaign): IShoppingList {
  return {
    items: (campaign.shoppingList?.items ?? []).map((item) =>
      item.status === 'in_transit' && item.deliveryDate
        ? { ...item, deliveryDate: shownArrival(campaign, item.deliveryDate) }
        : item,
    ),
  };
}
