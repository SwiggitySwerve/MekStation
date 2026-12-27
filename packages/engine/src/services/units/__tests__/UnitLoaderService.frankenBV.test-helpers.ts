import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { parseUnit } from '../unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '../unitLoaderService/unitLoader';

// C1's pinned Java measurements. Pins: config/reference-policy/derivation.json goalPins.
// MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
// megamek/src/megamek/common/battlevalue/MekBVCalculator.java:80-123 includes gyro;
// megamek/src/megamek/common/units/Mek.java:1062-1087 owns donor-tonnage internals.
// mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985: data/mekfiles/meks/
// Snords Irregulars/Hybrid Rifleman RFL-3N (Sneede).mtf:34-43 and (Sneede II).mtf:34-42;
// XTRs/Boondocks/Temax Cat Ninjabolt TMC-NB.mtf:35-43;
// XTRs/Mercenaries/Schwerer Gustav.mtf:35-43.
export const fixtures = [
  {
    file: '3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json',
    structureBV: 181.5,
    bv: 1248,
  },
  {
    file: '6-dark-age/standard/Hybrid Rifleman RFL-3N (Sneede II).json',
    structureBV: 181.5,
    bv: 2165,
  },
  {
    file: '5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json',
    structureBV: 113.5,
    bv: 1490,
  },
  {
    file: '5-civil-war/standard/Schwerer Gustav Unknown.json',
    structureBV: 149,
    bv: 1643,
  },
];

export function load(file: string): UnitState {
  const definition = parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', file),
        'utf8',
      ),
    ),
    file,
  );
  return new UnitLoaderService().mapToUnitState(definition, true);
}

// 65 t, walk 4: two jets in the left torso, one in each leg.
export const temax = () =>
  load('5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json');

export function withDonors(
  state: UnitState,
  donors: Record<string, number>,
): UnitState {
  const frankenStructure = state.frankenStructure;
  if (!frankenStructure) throw new Error('Expected a FrankenMek');
  return {
    ...state,
    frankenStructure: {
      ...frankenStructure,
      locationTonnage: { ...frankenStructure.locationTonnage, ...donors },
    },
  };
}
