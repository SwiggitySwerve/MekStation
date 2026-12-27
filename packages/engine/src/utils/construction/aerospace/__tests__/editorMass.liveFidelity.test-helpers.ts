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

/** Imports BLK text; throws with `label` unless it yields an aerospace definition. */
export async function importAerospaceDefinition(
  content: string,
  label = 'BLK',
): Promise<AerospaceDefinition> {
  const imported = await importBLKDefinition(content);
  if (!imported.success) {
    throw new Error(
      `${label} import failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error(`Expected aerospace definition from ${label} import`);
  }
  return imported.data.definition;
}

export async function importAerospaceBlk(content: string) {
  const definition = await importAerospaceDefinition(content);
  return { definition, state: mapAerospaceDefinitionToState(definition) };
}

export function parseBlkOrThrow(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}
