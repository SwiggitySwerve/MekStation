/**
 * What a unit's design costs new, from the bundled equipment price list. It
 * needs no load step, so the browser and the server read the same price.
 * Only 'Mechs have a price so far.
 */
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import {
  calculateMechCost,
  type IMechCostUnit,
} from '@/lib/unit-cost/mechCost';
import {
  createEquipmentPriceLookup,
  type EquipmentPriceLookup,
  type IPricedEquipment,
} from '@/lib/unit-cost/priceLookup';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';
import { logger } from '@/utils/logger';

let lookup: EquipmentPriceLookup | undefined;

function bundledPrices(): EquipmentPriceLookup {
  lookup ??= createEquipmentPriceLookup(
    [
      ...WEAPON_CATALOG_FILES,
      ...AMMUNITION_CATALOG_FILES,
      ...ELECTRONICS_CATALOG_FILES,
      ...MISCELLANEOUS_CATALOG_FILES,
    ].flatMap((file) => (file.items ?? []) as unknown as IPricedEquipment[]),
  );
  return lookup;
}

/**
 * The new price of a unit file or saved design, or undefined when it is not a
 * 'Mech or cannot be priced. Parts without a known price add nothing, as they
 * do when the unit is sold.
 */
export function unitNewPrice(design: unknown): IUnitNewPrice | undefined {
  if (!design || typeof design !== 'object' || !('gyro' in design)) return;
  const { techBase, techBaseMode } = design as {
    readonly techBase?: unknown;
    readonly techBaseMode?: unknown;
  };
  try {
    const { total } = calculateMechCost(
      design as unknown as IMechCostUnit,
      bundledPrices(),
    );
    if (!Number.isFinite(total) || total <= 0) return;
    return {
      cBills: total,
      ...(typeof techBase === 'string' && { techBase }),
      ...(typeof techBaseMode === 'string' && { techBaseMode }),
    };
  } catch (error) {
    logger.warn('Could not price a campaign unit', { error });
    return;
  }
}
