/**
 * FixedWingSupport BLK fixtures shared by the engine and store cases of the armor
 * material flow tests.
 */

import { importAerospaceDefinition } from './editorMass.liveFidelity.test-helpers';
import { blkText } from './fixedWingSupport.test-helpers';

export function buildFwsBlk(
  overrides: Readonly<Record<string, string | undefined>> = {},
): string {
  return blkText({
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
  });
}

export function importFwsOrThrow(text: string) {
  return importAerospaceDefinition(text, 'FWS BLK');
}
