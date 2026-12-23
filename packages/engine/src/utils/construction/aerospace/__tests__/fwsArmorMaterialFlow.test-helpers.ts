/**
 * FixedWingSupport BLK fixtures shared by the engine and store cases of the armor
 * material flow tests.
 */

import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { type AerospaceDefinition } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';

export function buildFwsBlk(
  overrides: Readonly<Record<string, string | undefined>> = {},
): string {
  const tags: Record<string, string | undefined> = {
    BlockVersion: '1',
    Version: 'MAM0',
    UnitType: 'FixedWingSupport',
    Name: 'Phase2 Probe FWS',
    Model: 'P2-1',
    year: '3145',
    type: 'IS Level 3',
    motion_type: 'Aerodyne',
    Tonnage: '50',
    SafeThrust: '4',
    engine_type: '0',
    heatsinks: '0',
    sink_type: '0',
    fuel: '10',
    structural_tech_rating: '3',
    engine_tech_rating: '3',
    armor_tech_rating: '3',
    armor: '16\n0\n0\n0',
    'Body Equipment': 'Armored Chassis',
    ...overrides,
  };
  return Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `<${key}>\n${value}\n</${key}>`)
    .join('\n\n');
}

export async function importFwsOrThrow(
  blkText: string,
): Promise<AerospaceDefinition> {
  const result = await importBLKDefinition(blkText);
  if (!result.success) {
    throw new Error(
      `Expected FWS BLK import success: ${result.error.message} (${result.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', result.data.definition)) {
    throw new Error('Expected aerospace definition');
  }
  return result.data.definition;
}
