/** All the parts one unit's open repairs still lack, as a single order. */
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  companyPartPrice,
  repairSupportShare,
} from '../contracts/employerSupport';
import { type IPartNeed, unitPartsNeeded } from '../repair/partsNeeded';
import { unitPartOrder } from '../repair/supplyPrice';
import { partOrderRefusal } from './orderableParts';

export interface IUnitPartsOrder {
  readonly parts: readonly IPartNeed[];
  /** C-bills the company pays for all of `parts`. */
  readonly price: number;
  /** The share of the full price the employer pays, 0 to 1. */
  readonly employerShare: number;
  /** The names of missing parts this campaign may not order. */
  readonly barred: readonly string[];
}

/** What to order for `unitId`: what stores and open orders leave it short of. */
export function unitPartsOrder(
  campaign: ICampaign,
  unitId: string,
): IUnitPartsOrder {
  const missing = unitPartsNeeded(
    campaign.repairQueue,
    campaign.partsInventory,
    campaign.shoppingList,
    unitId,
    campaign.options.compatibleAmmunition,
  );
  const isBarred = ({ partId }: IPartNeed): boolean =>
    !!(
      partOrderRefusal(campaign, partId) ??
      unitPartOrder(campaign, partId).refusal
    );
  const parts = missing.filter((need) => !isBarred(need));
  return {
    parts,
    price: parts.reduce(
      (sum, { partId, quantity }) =>
        sum + companyPartPrice(campaign, partId, quantity),
      0,
    ),
    employerShare: repairSupportShare(campaign),
    barred: missing.filter(isBarred).map(({ partName }) => partName),
  };
}
