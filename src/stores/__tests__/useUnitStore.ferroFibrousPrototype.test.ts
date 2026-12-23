import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type PropsWithChildren } from 'react';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { useUnitValidation } from '@/hooks/useUnitValidation';
import { useWeightValidation } from '@/hooks/validation/useWeightValidation';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { prototypeJenner } from '@/services/units/unitLoaderService/__tests__/ferroFibrousPrototype.test-helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/useUnitStore';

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

it('loads Jenner Grace with Java armor mass and valid construction', () => {
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(prototypeJenner),
    true,
  );
  const store = createUnitStore(state);
  const wrapper = ({ children }: PropsWithChildren) =>
    createElement(UnitStoreContext.Provider, { value: store }, children);
  const { result } = renderHook(
    () => ({
      weight: useWeightValidation(),
      validation: useUnitValidation({ debounceMs: 0 }),
    }),
    { wrapper },
  );

  // 80 allocated points: TestMek.getWeightArmor's half-ton ceiling is 4.5 t.
  // Standard-density fallback buys those points at 5 t and makes it 35.5/35 t.
  expect(state.armorTonnage).toBe(4.5);
  expect(buildBattleMechPreviewProjection(state).battleValue).toBe(702);
  expect(result.current.weight.allocatedWeight).toBe(35);
  expect(result.current.validation.isLoading).toBe(false);
  expect(
    result.current.validation.result?.results.flatMap((rule) => rule.errors),
  ).toEqual([]);
  expect(result.current.validation.isValid).toBe(true);
});
