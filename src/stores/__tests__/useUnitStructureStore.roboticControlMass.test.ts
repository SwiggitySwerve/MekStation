import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  id,
  loader,
} from '@/services/units/unitLoaderService/__tests__/roboticControlMass.test-helpers';
import { createCalculatedEquipment } from '@/stores/unit/unitEquipmentAddition';
import { applyTonnageChange } from '@/stores/unit/useUnitStructureStore.helpers';

import revenant from '../../../public/data/units/battlemechs/5-civil-war/experimental/Revenant UBM-1A.json';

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

it('prices an added control and resizes it across half-ton steps', () => {
  const state = loader.mapToUnitState(revenant, true);
  const definition = getEquipmentLookupService().getById(id);
  if (!definition) throw new Error('Missing standard SRCS definition');
  const added = createCalculatedEquipment(definition, 'test-control', state);
  expect(added.weight).toBe(1.5);
  const resized = applyTonnageChange({
    ...state,
    equipment: [added],
    oldTonnage: state.tonnage,
    newTonnage: 35,
    enhancement: null,
  });
  expect(
    resized.equipment.find((item) => item.equipmentId === id)?.weight,
  ).toBe(2);
});
