import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getEditorMechWeightBreakdown } from '@/utils/construction/editorMechWeight';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';

import nova from '../../../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Black Hawk A.json';
import avatar from '../../../../../../../public/data/units/battlemechs/4-clan-invasion/experimental/Avatar AV1-OR.json';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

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

it('loads Black Hawk (Nova) A at its legal 50-ton weight', () => {
  const state = new UnitLoaderService().mapToUnitState(nova, true);
  const { weights } = getEditorMechWeightBreakdown(
    state.tonnage,
    state,
    state.armorTonnage,
    state.configuration,
  );
  expect(weights.engineWeight).toBe(6.5);
  expect(
    weights.totalStructuralWeight + getEquipmentPayloadWeight(state.equipment),
  ).toBe(50);
});

it.each([nova, avatar])(
  'restores $chassis $model native pod critical slots',
  (unit) => {
    const state = new UnitLoaderService().mapToUnitState(parseUnit(unit), true);
    const issues = getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
    );
    expect(issues).toEqual([]);
  },
);
