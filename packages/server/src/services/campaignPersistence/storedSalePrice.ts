/**
 * What a unit of the stored campaign sells for, from the design this server
 * keeps for it. The page prices the same design with the same function
 * (`quoteUnitSale`), from the price list it loaded.
 */
import type { StoredUnitSalePrice } from '@/lib/campaign/finances/savedMoneyRefusal';
import type { IUnitSaleQuote } from '@/lib/finances/unitSaleValue';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { unitSaleQuote } from '@/lib/campaign/markets/unitSale';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';

import { readAssignedDesign } from './readAssignedDesign';

/** Undefined when the design cannot be read or its kind has no price. */
export function storedSaleQuote(
  campaign: ICampaign,
  unit: IRosterUnitProjection,
): IUnitSaleQuote | undefined {
  const assigned = readAssignedDesign(campaign.id, unit);
  return assigned.kind === 'bound'
    ? unitSaleQuote(campaign, unit.unitId, assigned.design, catalogPrice)
    : undefined;
}

export const storedSalePrice: StoredUnitSalePrice = (campaign, unit) =>
  storedSaleQuote(campaign, unit)?.price;
