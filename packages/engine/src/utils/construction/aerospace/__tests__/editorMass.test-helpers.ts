/**
 * Catalog fixtures shared by the aerospace editor mass, state->BV projection and
 * BV input tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';

export const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

export function loadCatalogAerospaceState(fileName: string, id?: string) {
  const raw = JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return {
    definition: parsed,
    state: mapAerospaceDefinitionToState(parsed, { id }),
  };
}

export function loadCatalogState(fileName: string) {
  return loadCatalogAerospaceState(fileName).state;
}
