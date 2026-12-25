/**
 * What everything a company owns would sell for: its units and the parts in its
 * stores (MekHQ e7adc2c6f, Accountant.java:1127-1134). A unit whose price the
 * campaign does not know yet counts nothing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { unitSaleValue } from '@/lib/finances/unitSaleValue';

import { partSalePrice } from '../markets/partSale';
import { countParts } from '../partsInventory';

export interface ICompanyValue {
  readonly units: number;
  readonly parts: number;
}

export function companyValue(campaign: ICampaign): ICompanyValue {
  const sum = (values: readonly number[]) =>
    values.reduce((total, value) => total + value, 0);
  return {
    units: sum(
      Object.entries(campaign.unitMaxStates ?? {}).map(
        ([unitId, { newPrice }]) =>
          newPrice
            ? unitSaleValue(campaign, unitId, newPrice, newPrice.cBills).price
            : 0,
      ),
    ),
    parts: sum(
      Array.from(countParts(campaign.partsInventory), ([partId, quantity]) =>
        partSalePrice(campaign, partId, quantity),
      ),
    ),
  };
}
