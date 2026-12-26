/**
 * Catalog and BLK fixtures shared by the engine and store cases of the live
 * editor mass fidelity tests.
 */

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';

const parser = new BlkParserService();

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
