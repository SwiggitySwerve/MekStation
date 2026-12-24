/**
 * What a unit's design costs new, from the bundled equipment price list. It
 * needs no load step, so the browser and the server read the same price.
 * 'Mechs and combat vehicles have a price.
 */
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import { logger } from '@/utils/logger';

/**
 * The new price of a unit file or saved design, or undefined when its kind has
 * none or it cannot be priced. Parts without a known price add nothing, as they
 * do when the unit is sold.
 */
export function unitNewPrice(design: unknown): IUnitNewPrice | undefined {
  if (!design || typeof design !== 'object') return;
  const { techBase, techBaseMode } = design as {
    readonly techBase?: unknown;
    readonly techBaseMode?: unknown;
  };
  try {
    const total = calculateUnitCost(design, catalogPrice)?.total;
    if (!total || !Number.isFinite(total) || total < 0) return;
    return {
      cBills: total,
      priceGroup: unitPriceGroup(design),
      ...(typeof techBase === 'string' && { techBase }),
      ...(typeof techBaseMode === 'string' && { techBaseMode }),
    };
  } catch (error) {
    logger.warn('Could not price a campaign unit', { error });
    return;
  }
}
