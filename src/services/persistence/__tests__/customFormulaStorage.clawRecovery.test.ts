import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { FormulaRegistry } from '@/services/equipment/FormulaRegistry';
import { getVariableEquipmentFormulas } from '@/services/equipment/variableEquipmentFormulas';
import { customFormulaStorage } from '@/services/persistence/customFormulaStorage';
import { fixed } from '@/types/equipment/VariableEquipment';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
jest.mock('@/services/persistence/IndexedDBService', () => ({
  getIndexedDBService: () => ({ put: jest.fn().mockResolvedValue(undefined) }),
  STORES: { CUSTOM_FORMULAS: 'custom-formulas' },
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

it('retains exact-ID custom formula precedence', async () => {
  const registry = new FormulaRegistry(customFormulaStorage);
  const custom = {
    weight: fixed(9),
    criticalSlots: fixed(1),
    cost: fixed(1),
    requiredContext: [],
  };
  await registry.registerCustomFormulas('claw', custom);
  expect(registry.getFormulas('claw')).toBe(custom);
  expect(registry.getFormulas('claws')).toBe(
    getVariableEquipmentFormulas('claws'),
  );
});
