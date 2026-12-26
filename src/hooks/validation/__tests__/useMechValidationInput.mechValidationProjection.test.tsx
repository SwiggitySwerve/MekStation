import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { useMechValidationInput } from '@/hooks/validation/useMechValidationInput';
import { useWeightValidation } from '@/hooks/validation/useWeightValidation';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { createUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { variants } from '@/utils/validation/__tests__/mechValidationProjection.test-helpers';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

let mockReady = false;
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: mockReady }),
}));

test.each(variants)(
  'pure projection equals complete hook input for %s',
  (_name, patch) => {
    const state = {
      ...createDefaultUnitState({
        id: 'pure',
        name: 'Pure',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      ...patch,
    };
    const store = createUnitStore(state);
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(UnitStoreContext.Provider, { value: store }, children);
    for (const ready of [false, true]) {
      mockReady = ready;
      const { result, unmount } = renderHook(
        () => ({
          input: useMechValidationInput(),
          weight: useWeightValidation(),
        }),
        { wrapper },
      );
      const pure = projectMechValidation(store.getState(), {
        totalStructuralWeight: result.current.weight.structuralWeight,
        equipmentRegistryReady: ready,
        equipmentCatalog: getEquipmentLookupService().getDesignEquipment(),
      });
      expect(pure).toStrictEqual(result.current.input);
      expect(pure.armorType).toBe(state.armorType);
      expect(pure.techBaseMode).toBe(state.techBaseMode);
      unmount();
    }
  },
);

test('focused validation weight retains bimodal LAM conversion mass', () => {
  const state = {
    ...createDefaultUnitState({
      name: 'LAM',
      tonnage: 55,
      techBase: TechBase.INNER_SPHERE,
    }),
    configuration: MechConfiguration.LAM,
    lamType: 'Bimodal',
  };
  const store = createUnitStore(state);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(UnitStoreContext.Provider, { value: store }, children);
  const { result } = renderHook(
    () => ({
      weight: useWeightValidation(),
      calculations: useUnitCalculations(
        state.tonnage,
        state,
        state.armorTonnage,
        state.configuration,
      ),
    }),
    { wrapper },
  );
  expect(result.current.calculations.conversionWeight).toBe(9);
  expect(result.current.weight.structuralWeight).toBe(
    result.current.calculations.totalStructuralWeight,
  );
});
