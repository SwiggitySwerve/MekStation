/**
 * Stores that restock themselves. Every Monday, with the option on, the
 * campaign orders the parts its open repairs lack and tops its spare armor and
 * ammunition up to a share of what its units carry. MekHQ e7adc2c6f does this
 * on Mondays (CampaignNewDayManager.java:540-552) and keeps 100% of armor and
 * ammunition (CampaignOption.java, AUTO_LOGISTICS_ARMOR and _AMMUNITION).
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { getAllUnits } from '@/types/campaign/Campaign';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

import { companyPartPrice } from '../contracts/employerSupport';
import {
  DayPhase,
  isMonday,
  type IDayEvent,
  type IDayProcessor,
} from '../dayPipeline';
import { partIdFor } from '../partIdentity';
import { orderPriceRefusal, payForOrder } from '../repair/orderPayment';
import { partsNeeded, type IPartNeed } from '../repair/partsNeeded';
import { unitPartOrder } from '../repair/supplyPrice';
import { partOrderRefusal } from './orderableParts';
import {
  addRequest,
  createAcquisitionRequest,
  normalizeShoppingList,
} from './shoppingList';

/** The spare armor and ammunition the campaign wants to keep in stores. */
function stockLevels(campaign: ICampaign): readonly IPartNeed[] {
  const share = (campaign.options.restockLevelPercent ?? 100) / 100;
  return getAllUnits(campaign).flatMap((unitId) => {
    const full = campaign.unitMaxStates?.[unitId];
    if (!full) return [];
    const armor = Object.values(full.maxArmorPerLocation);
    return [
      {
        partId: partIdFor('standard-armor-pt'),
        partName: 'Armor Points',
        quantity: Math.ceil(share * armor.reduce((sum, one) => sum + one, 0)),
        isConsumable: false,
      },
      ...Object.entries(full.maxAmmoPerBin).map(([bin, rounds]) => ({
        partId: partIdFor(`ammo-${bin}`),
        partName: `Ammo Rounds (${bin})`,
        quantity: Math.ceil(share * rounds),
        isConsumable: true,
      })),
    ].filter(({ quantity }) => quantity > 0);
  });
}

export const restockProcessor: IDayProcessor = {
  id: 'restock',
  phase: DayPhase.EVENTS,
  displayName: 'Restock Stores',

  process(campaign, date) {
    if (!campaign.options.restockParts || !isMonday(date))
      return { events: [], campaign };
    let finances = campaign.finances;
    let shoppingList = normalizeShoppingList(
      campaign.shoppingList,
      date,
      campaign.partsInventory,
    ) ?? { items: [] };
    const events: IDayEvent[] = [];
    for (const need of partsNeeded(
      campaign.repairQueue,
      campaign.partsInventory,
      shoppingList,
      stockLevels(campaign),
    )) {
      // The same day run again finds its own order and does not pay twice.
      const id = `req-restock-${date.toISOString().slice(0, 10)}-${need.partId}`;
      if (shoppingList.items.some((order) => order.id === id)) continue;
      const price = companyPartPrice(
        { ...campaign, shoppingList },
        need.partId,
        need.quantity,
      );
      const refusal =
        partOrderRefusal({ ...campaign, currentDate: date }, need.partId) ??
        unitPartOrder(campaign, need.partId).refusal ??
        orderPriceRefusal({ finances }, price);
      const what = `${need.quantity} ${need.partName}`;
      if (refusal) {
        events.push({
          type: 'restock',
          description: `Could not restock ${what}. ${refusal}`,
          severity: 'warning',
        });
        continue;
      }
      finances = payForOrder(
        { finances, currentDate: date },
        {
          orderId: id,
          price,
          type: TransactionType.PartPurchase,
          description: `Restocked ${what}`,
        },
      );
      shoppingList = addRequest(shoppingList, {
        ...createAcquisitionRequest({
          ...need,
          // The rating the order form starts with; parts have no other owner.
          availability: AvailabilityRating.D,
          ...(price > 0 ? { price } : {}),
        }),
        id,
      });
      events.push({
        type: 'restock',
        description: `Ordered ${what} for stores`,
        severity: 'info',
        data: { requestId: id, price },
      });
    }
    return events.length === 0
      ? { events, campaign }
      : { events, campaign: { ...campaign, finances, shoppingList } };
  },
};
