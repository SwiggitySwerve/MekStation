/**
 * The prices of the equipment catalog built into the app. They need no load
 * step, so the browser, the server and scripts read the same price.
 */
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';

import {
  createEquipmentPriceLookup,
  type EquipmentPriceLookup,
  type IPricedEquipment,
} from './priceLookup';

let items: readonly IPricedEquipment[] | undefined;
let lookup: EquipmentPriceLookup | undefined;

/** A later file wins, so weapons come last, as in the loaded catalog. */
export function catalogItems(): readonly IPricedEquipment[] {
  return (items ??= [
    ...ELECTRONICS_CATALOG_FILES,
    ...MISCELLANEOUS_CATALOG_FILES,
    ...AMMUNITION_CATALOG_FILES,
    ...WEAPON_CATALOG_FILES,
  ].flatMap((file) => (file.items ?? []) as unknown as IPricedEquipment[]));
}

export const catalogPrice: EquipmentPriceLookup = (id, kind) => {
  lookup ??= createEquipmentPriceLookup(catalogItems());
  return lookup(id, kind);
};
