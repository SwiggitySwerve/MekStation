import {
  expectJavaCatalogAddition,
  javaCatalogAdditions,
} from '@/__tests__/helpers/equipmentJavaAdditions.test-helpers';

import {
  WEAPON_CATALOG_FILES,
  AMMUNITION_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
} from '../equipmentBVCatalogData';
import { getEquipmentEntry } from '../equipmentBVResolver';

// Which item each equipment name finds is guarded by
// scripts/equipment-catalog/resolution.test.mjs, a node:test file run by the
// "equipment catalog generator and resolution guards" static check.

const generatedCatalogItems = [
  ...WEAPON_CATALOG_FILES,
  ...AMMUNITION_CATALOG_FILES,
  ...MISCELLANEOUS_CATALOG_FILES,
].flatMap((file) => file.items ?? []);
it.each(javaCatalogAdditions)(
  'pins all added Java values and source citation: $native',
  (row) => {
    expectJavaCatalogAddition(
      generatedCatalogItems.find((item) => item.id === row.values.id),
    );
    // The BV lookup must hand out the same values as the catalog file.
    expectJavaCatalogAddition(getEquipmentEntry(String(row.values.id)), 'bv');
  },
);
