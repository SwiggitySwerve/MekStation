import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';

import { useMechValidationInput } from '@/hooks/validation/useMechValidationInput';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitStoreContext, createUnitStore } from '@/stores/useUnitStore';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import crab from '../../../../public/data/units/battlemechs/5-civil-war/advanced/King Crab KGC-008.json';
import turtle from '../../../../public/data/units/battlemechs/5-civil-war/standard/Great Turtle GTR-2.json';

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

it.each([crab, turtle])(
  'validates $chassis $model with its own cockpit and refreshes on edit',
  (source) => {
    const store = createUnitStore(
      new UnitLoaderService().mapToUnitState(source, true),
    );
    const { result } = renderHook(() => useMechValidationInput(), {
      wrapper: ({ children }) =>
        createElement(UnitStoreContext.Provider, { value: store }, children),
    });
    const headErrors = () =>
      (result.current.equipmentSlotIssues ?? []).filter(
        (issue) => issue.location === MechLocation.HEAD,
      );
    expect(headErrors()).toEqual([]);
    act(() => store.setState({ cockpitType: CockpitType.STANDARD }));
    expect(headErrors().length).toBeGreaterThan(0);
  },
);
