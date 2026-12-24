/**
 * Build step: writes the Battle Value of every catalog unit into the image
 * folder named on the command line. The built server reads the file
 * (`nodeCatalogBV.ts`), so its first catalog request does not calculate
 * thousands of units.
 *
 * Run by scripts/next/store-battle-values.mjs with the checkout as the folder.
 */
import * as fs from 'fs';
import * as path from 'path';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { STORED_BATTLE_VALUES } from '@/services/units/nodeCatalogBV';
import { unitFamilyKey } from '@/types/unit/UnitIndex';

const imageDir = process.argv[2];
if (imageDir === undefined) throw new Error('Name the image folder.');

const units = getNodeCanonicalUnitService().getIndexSyncWithBV({
  family: 'all',
  strict: true,
});
fs.writeFileSync(
  path.join(imageDir, STORED_BATTLE_VALUES),
  JSON.stringify(
    Object.fromEntries(
      units.flatMap(({ id, family, bv }) =>
        bv === undefined
          ? []
          : [[unitFamilyKey(id, family ?? 'battlemechs'), bv]],
      ),
    ),
  ),
);
