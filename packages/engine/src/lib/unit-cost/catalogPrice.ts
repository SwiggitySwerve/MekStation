/**
 * The prices of the equipment catalog built into the app. They need no load
 * step, so the browser, the server and scripts read the same price.
 */
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';

import {
  createEquipmentPriceLookup,
  type EquipmentPriceLookup,
  type IPricedEquipment,
} from './priceLookup';

let lookup: EquipmentPriceLookup | undefined;

/** A later file wins, so weapons come last, as in the loaded catalog. */
export const catalogPrice: EquipmentPriceLookup = (id, kind) => {
  lookup ??= createEquipmentPriceLookup(
    [
      ...ELECTRONICS_CATALOG_FILES,
      ...MISCELLANEOUS_CATALOG_FILES,
      ...AMMUNITION_CATALOG_FILES,
      ...WEAPON_CATALOG_FILES,
    ].flatMap((file) => (file.items ?? []) as unknown as IPricedEquipment[]),
  );
  return lookup(id, kind);
};
