/**
 * Catalog fixture shared by the engine and store cases of the aerospace editor
 * mass tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';

export function loadCatalogAerospaceState(fileName: string) {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return {
    definition: parsed,
    state: mapAerospaceDefinitionToState(parsed),
  };
}

export function loadCatalogState(fileName: string) {
  return loadCatalogAerospaceState(fileName).state;
}
