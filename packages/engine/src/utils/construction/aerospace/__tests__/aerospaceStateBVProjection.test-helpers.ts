/**
 * Catalog fixtures shared by the engine and record-sheet cases of the aerospace
 * state->BV projection.
 */

import fs from 'node:fs';
import path from 'node:path';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

export const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

export function loadFixture(fileName: string) {
  const raw = JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition: ${fileName}`);
  }
  return {
    raw,
    canonicalBV: calculateUnitBV(raw),
    state: mapAerospaceDefinitionToState(parsed),
  };
}
