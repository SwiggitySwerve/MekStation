/**
 * Source-fact infantry BV prices trooper weapons from the equipment catalog,
 * not from a second name→BV table: change the catalog entry and the unit's BV
 * follows it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';

import { mapInfantryDefinition } from '../libraryMapping';

const overrides = new Map<string, number>();

jest.mock('@/utils/construction/equipmentBVResolver', () => {
  const actual = jest.requireActual('@/utils/construction/equipmentBVResolver');
  return {
    ...actual,
    getEquipmentEntry: (key: string) => {
      const entry = actual.getEquipmentEntry(key);
      const battleValue = entry ? overrides.get(entry.id) : undefined;
      return battleValue === undefined ? entry : { ...entry, battleValue };
    },
  };
});

function camelGyrojetBV(): number {
  const definition = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/infantry/beast-infantry-camel-gyrojet.json',
      ),
      'utf8',
    ),
  ) as IUnitContract;
  const config = mapInfantryDefinition(definition);
  return computeInfantryStateBV({
    ...createDefaultInfantryState(config),
    ...config,
  }).final;
}

describe('source-fact infantry BV', () => {
  afterEach(() => overrides.clear());

  it('reads the trooper weapon BV from the catalog entry', () => {
    // Pinned BV 61 with Gyrojet Rifle BV 1.07 (InfantryRifleGyrojetRifleWeapon.java:70).
    expect(camelGyrojetBV()).toBe(61);
    overrides.set('gyrojet-rifle-registry', 2.14);
    expect(camelGyrojetBV()).toBeGreaterThan(61);
  });
});
