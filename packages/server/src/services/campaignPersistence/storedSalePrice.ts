/**
 * What a unit of the stored campaign sells for, from the design this server
 * keeps for it. The page prices the same design with the same functions
 * (`quoteUnitSale`), from the price list it loaded.
 */
import type { StoredUnitSalePrice } from '@/lib/campaign/finances/savedMoneyRefusal';

import { unitSaleValue } from '@/lib/campaign/markets/unitSale';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';

import { readAssignedDesign } from './readAssignedDesign';

/** Undefined when the design cannot be read or its kind has no price. */
export const storedSalePrice: StoredUnitSalePrice = (campaign, unit) => {
  const assigned = readAssignedDesign(campaign.id, unit);
  if (assigned.kind !== 'bound') return undefined;
  const cost = calculateUnitCost(assigned.design, catalogPrice);
  return (
    cost &&
    unitSaleValue(campaign, unit.unitId, assigned.design, cost.total).price
  );
};
