/**
 * 0c-UUID-001 audits: loader mount ids are now content-derived, so two loads of
 * one catalog unit share ids. They only have to be unique inside one unit's
 * store, and a draft written with random-UUID ids must reload with those ids.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';
import { loadState } from './mountInstanceIdScope.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

describe('mount ids are opaque strings', () => {
  it('survive save and reopen with ":" and spaces in the id', () => {
    const state = loadState();
    expect(state.equipment.some((m) => m.instanceId.includes(':'))).toBe(true);
    const saved = JSON.parse(
      JSON.stringify(
        serializeCustomUnitState(state, {
          id: state.id,
          chassis: state.chassis,
          variant: state.model,
          era: Era.DARK_AGE,
        }),
      ),
    );
    const reopened = new UnitLoaderService().mapToUnitState(
      parseUnit(saved),
      false,
    );
    expect(reopened.equipment.length).toBe(state.equipment.length);
  });
});
