/** Catalog Battle Armor reader for the legacy suit-mass reopen suite
 * (battleArmorLegacySuitMassReopen.test.ts, which holds the pins). */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract, type IUnitContract } from '@/types/contracts';

const BA_DIR = 'public/data/units/battlearmor';

export function loadCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}
