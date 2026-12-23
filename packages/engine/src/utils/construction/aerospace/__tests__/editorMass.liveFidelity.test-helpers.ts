/**
 * Catalog and BLK fixtures shared by the engine and store cases of the live
 * editor mass fidelity tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';

const parser = new BlkParserService();

export function loadCatalogState(fileName: string) {
  const parsed = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace', fileName),
        'utf8',
      ),
    ),
  );
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return mapAerospaceDefinitionToState(parsed);
}

export async function importAerospaceBlk(content: string) {
  const imported = await importBLKDefinition(content);
  if (!imported.success) {
    throw new Error(
      `BLK import failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error('Expected aerospace definition from BLK import');
  }
  return {
    definition: imported.data.definition as AerospaceDefinition,
    state: mapAerospaceDefinitionToState(imported.data.definition),
  };
}

export function parseBlkOrThrow(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}
