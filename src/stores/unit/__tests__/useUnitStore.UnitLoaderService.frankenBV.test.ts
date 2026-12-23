import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  fixtures,
  load,
} from '@/services/units/__tests__/UnitLoaderService.frankenBV.test-helpers';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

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
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

it('clears donor tonnage from the BV input after an editor structure-type change', () => {
  const store = createUnitStore(load(fixtures[0].file));
  store.getState().setInternalStructureType(InternalStructureType.REINFORCED);
  const state = store.getState();
  expect(state.frankenStructure).toBeUndefined();
  const input = buildEditableMechBVInput(
    projectEditableMech(buildEditableMechProjectionInput(state), 0),
  );
  expect(input.structure.type).toBe(InternalStructureType.REINFORCED);
  expect(input.structure.locationTonnage).toBeUndefined();
});
