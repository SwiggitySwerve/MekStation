/**
 * Selling parts from stores. MekHQ e7adc2c6f sells a part for its value, a used
 * one at the used price of its quality (ForceQuartermaster.java:767, Part.java:
 * 337-367). The new price here is what the campaign pays for an order today, so
 * a part never sells for more than another costs, and one that costs nothing
 * brings nothing. Parts that open repairs will use are not for sale.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { ratedActuatorName } from '@/lib/unit-cost/ratedActuator';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { usedPriceShare } from '@/types/campaign/options/usedPrices';
import {
  DEFAULT_UNIT_QUALITY,
  PartQuality,
} from '@/types/campaign/quality/PartQuality';

import { partIdFor, stockIdOf } from '../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  coverNeeds,
} from '../partsInventory';
import { displayPartNames } from '../repair/partDisplayName';
import { needsBesideSpares } from '../repair/partsNeeded';
import { orderedPartPrice } from '../repair/supplyPrice';
import { localMarketRefusal } from './offerLifecycle';

export interface IStoredPart {
  readonly partId: string;
  readonly partName: string;
  readonly inStores: number;
  /** How many no open repair needs. */
  readonly forSale: number;
}

/** Everything in stores, by name, with what may be sold of it. */
export function storedParts(campaign: ICampaign): readonly IStoredPart[] {
  // What is left of each part once the open repairs have taken theirs.
  const left = new Map(countParts(campaign.partsInventory));
  coverNeeds(
    left,
    needsBesideSpares(campaign.repairQueue, left).map(({ part }) => ({
      partId: partIdFor(part.partId),
      quantity: part.quantity,
    })),
    campaign.options.compatibleAmmunition,
  );
  const names = new Map(
    (campaign.partsInventory ?? []).map((lot) => [
      stockIdOf(lot),
      ratedActuatorName(partIdFor(lot.partId), lot.unitTonnage) ?? lot.partName,
    ]),
  );
  return Array.from(countParts(campaign.partsInventory))
    .filter(([, inStores]) => inStores > 0)
    .map(([partId, inStores]) => ({
      partId,
      partName: displayPartNames(names.get(partId) ?? partId),
      inStores,
      // A conversion can leave more rounds under a part than stores hold.
      forSale: Math.min(inStores, left.get(partId) ?? 0),
    }))
    .sort((a, b) => a.partName.localeCompare(b.partName));
}

const isQuality = (grade: string | undefined): grade is PartQuality =>
  Object.values<string | undefined>(PartQuality).includes(grade);

/** What `quantity` of a part brings, the oldest lots sold first. */
export function partSalePrice(
  campaign: ICampaign,
  partId: string,
  quantity: number,
): number {
  let left = quantity;
  let price = 0;
  for (const lot of campaign.partsInventory ?? []) {
    if (stockIdOf(lot) !== partId || left <= 0) continue;
    const sold = Math.min(lot.quantity, left);
    left -= sold;
    const quality = isQuality(lot.quality) ? lot.quality : DEFAULT_UNIT_QUALITY;
    price +=
      orderedPartPrice(campaign.options, partId, sold) *
      Math.min(1, usedPriceShare(campaign.options, quality));
  }
  return Math.floor(price);
}

export function partSaleRefusal(
  campaign: ICampaign,
  partId: string,
  quantity: number,
  dayAdvanceInFlight: boolean,
): string | undefined {
  const blocked = localMarketRefusal(campaign, dayAdvanceInFlight);
  if (blocked) return blocked;
  if (campaign.options.sellParts === false)
    return "Selling parts is off in this campaign's options.";
  if (!Number.isInteger(quantity) || quantity < 1)
    return 'Sell one part or more.';
  const part = storedParts(campaign).find((one) => one.partId === partId);
  if (!part) return 'This part is not in stores.';
  if (quantity > part.inStores) return `Only ${part.inStores} in stores.`;
  if (quantity > part.forSale)
    return `Open repairs need ${part.inStores - part.forSale} of these.`;
  return partSalePrice(campaign, partId, quantity) > 0
    ? undefined
    : 'Nobody pays for these, because an order of them costs nothing.';
}

/** The campaign after a sale nothing refuses. */
export function sellPartsFromCampaign(
  campaign: ICampaign,
  partId: string,
  quantity: number,
): Partial<ICampaign> {
  const name =
    storedParts(campaign).find((one) => one.partId === partId)?.partName ??
    partId;
  return {
    partsInventory: consumeRequiredParts(campaign.partsInventory, [
      { partId, quantity, matched: false },
    ]),
    finances: {
      ...campaign.finances,
      ...recordTransaction(campaign.finances, {
        id: `tx-part-sale-${partId}-${campaign.finances.transactions.length}`,
        type: TransactionType.Income,
        amount: new Money(partSalePrice(campaign, partId, quantity)),
        date: campaign.currentDate,
        description: `Sold ${quantity} ${name}`,
      }),
    },
  };
}
